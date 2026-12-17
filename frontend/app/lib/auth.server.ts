import "server-only";
import type { Pool, PoolClient } from "pg";
import { getDatabasePool, inTransaction } from "./customizations-db.server.ts";
import { InputError } from "./customizations.ts";
import { createSessionToken, sessionHash, validSessionToken, verifyPassword } from "./password.server.ts";
import { authenticateAd, type AdAuthenticator } from "./ad.server.ts";
import { lockStaffManagement, registerAdStaff, setStaffPassword } from "./staff-db.server.ts";
import { AuthError, MAX_LOGIN_FAILURES, SESSION_SECONDS, requireRole, type SessionUser, type StaffRole } from "./staff.ts";

export const SESSION_COOKIE = "customize_session";
type Executor = Pool | PoolClient;
const ALL_ROLES: readonly StaffRole[] = ["admin", "editor", "viewer"];
const LOGIN_FAILURE = "ログオンIDまたはパスワードが正しくないか、利用できない担当者です。繰り返し失敗した場合は15分待つか管理者に確認してください。";
let passwordRequests = 0;

interface CredentialRow extends SessionUser {
    password_hash: string | null;
    auth_version: string;
    failed_attempts: number;
    locked_until: Date | null;
    locked: boolean;
    usable: boolean;
}
export type LoginAttempt = { ok: true; user: SessionUser; token: string; expires: Date } | { ok: false };

function userValue(row: SessionUser): SessionUser {
    return {
        tanto_code: row.tanto_code, logon_id: row.logon_id, tanto_name: row.tanto_name,
        role: row.role, auth_provider: row.auth_provider, password_change_required: row.password_change_required,
        ...(row.session_expires_at ? { session_expires_at: row.session_expires_at } : {})
    };
}

async function credentialRow(client: PoolClient, column: "logon_id" | "tanto_code", value: string) {
    return (await client.query<CredentialRow>(`
        SELECT tanto_code, logon_id, tanto_name, role, auth_provider, password_change_required, password_hash,
            auth_version::text, failed_attempts, locked_until,
            COALESCE(locked_until > CLOCK_TIMESTAMP(), false) AS locked,
            (del_flg = 0 AND valid_from <= CURRENT_DATE AND
                (valid_until IS NULL OR valid_until >= CURRENT_DATE)) AS usable
        FROM public.m_tanto WHERE LOWER(${column}) = LOWER($1) FOR UPDATE
    `, [value])).rows[0];
}

async function failedAttempt(client: PoolClient, row: CredentialRow) {
    const count = Math.min(MAX_LOGIN_FAILURES, (row.locked_until === null ? row.failed_attempts : 0) + 1);
    await client.query(`
        UPDATE public.m_tanto SET failed_attempts = $2::smallint,
            locked_until = CASE WHEN $2::smallint >= $3::smallint THEN CLOCK_TIMESTAMP() + INTERVAL '15 minutes' ELSE NULL END
        WHERE tanto_code = $1
    `, [row.tanto_code, count, MAX_LOGIN_FAILURES]);
}

export async function attemptLogin(client: PoolClient, login: { logonId: string; password: string },
    previousToken: string | null = null, verifyAd: AdAuthenticator = authenticateAd): Promise<LoginAttempt> {
    let row = await credentialRow(client, "logon_id", login.logonId);
    if (row?.auth_provider === "local") {
        if (row.password_hash === null) throw new Error("Local account has no password hash");
        const matches = await verifyPassword(login.password.normalize("NFC"), row.password_hash);
        if (!row.usable || row.locked) return { ok: false };
        if (!matches) { await failedAttempt(client, row); return { ok: false }; }
    } else {
        if (row && (!row.usable || row.locked)) return { ok: false };
        const identity = await verifyAd(login);
        if (!identity) {
            if (row) await failedAttempt(client, row);
            return { ok: false };
        }
        if (identity.logonId.toLowerCase() !== login.logonId.toLowerCase()) {
            throw new InputError("AD認証結果のログオンIDが一致しません。管理者に確認してください。", 503);
        }
        if (!row) {
            await registerAdStaff(client, identity);
            row = await credentialRow(client, "logon_id", identity.logonId);
        }
        if (!row || row.auth_provider !== "ad" || !row.usable || row.locked) return { ok: false };
    }
    await client.query(`
        UPDATE public.m_tanto SET failed_attempts = 0, locked_until = NULL, last_login_at = CLOCK_TIMESTAMP()
        WHERE tanto_code = $1
    `, [row.tanto_code]);
    await client.query("DELETE FROM public.wg_auth_session WHERE expires_at <= CLOCK_TIMESTAMP()");
    if (validSessionToken(previousToken)) {
        await client.query("DELETE FROM public.wg_auth_session WHERE token_hash = $1", [sessionHash(previousToken)]);
    }
    const token = createSessionToken();
    const expires = (await client.query<{ expires_at: Date }>(`
        WITH issued AS (SELECT CLOCK_TIMESTAMP() AS now)
        INSERT INTO public.wg_auth_session (token_hash, tanto_code, auth_version, created_at, expires_at)
        SELECT $1, $2, $3, now, now + $4::integer * INTERVAL '1 second' FROM issued
        RETURNING expires_at
    `, [sessionHash(token), row.tanto_code, row.auth_version, SESSION_SECONDS])).rows[0].expires_at;
    return { ok: true, user: userValue({ ...row, session_expires_at: expires.toISOString() }), token, expires };
}

async function passwordWork<T>(operation: () => Promise<T>): Promise<T> {
    if (passwordRequests >= 4) throw new InputError("認証処理が混み合っています。少し待ってから再実行してください。", 429);
    passwordRequests += 1;
    try { return await operation(); }
    finally { passwordRequests -= 1; }
}

export async function loginWithPassword(login: { logonId: string; password: string }, previousToken: string | null) {
    const result = await passwordWork(() => inTransaction((client) => attemptLogin(client, login, previousToken)));
    // Failed-attempt counters must commit before an authentication error is returned.
    if (!result.ok) throw new AuthError(LOGIN_FAILURE, "UNAUTHENTICATED", 401);
    return result;
}

export async function getSessionUser(token: string | null, executor: Executor = getDatabasePool(), lock = false): Promise<SessionUser | null> {
    if (!validSessionToken(token)) return null;
    const row = (await executor.query<SessionUser>(`
        SELECT t.tanto_code, t.logon_id, t.tanto_name, t.role, t.auth_provider, t.password_change_required,
            to_jsonb(s.expires_at) #>> '{}' AS session_expires_at
        FROM public.wg_auth_session s JOIN public.m_tanto t ON t.tanto_code = s.tanto_code
        WHERE s.token_hash = $1 AND s.auth_version = t.auth_version AND s.expires_at > CLOCK_TIMESTAMP()
            AND t.del_flg = 0 AND t.valid_from <= CURRENT_DATE
            AND (t.valid_until IS NULL OR t.valid_until >= CURRENT_DATE)
        ${lock ? "FOR SHARE OF t" : ""}
    `, [sessionHash(token)])).rows[0];
    return row ? userValue(row) : null;
}

export async function requireSession(token: string | null, roles: readonly StaffRole[] = ALL_ROLES,
    executor: Executor = getDatabasePool(), options: { lock?: boolean; allowPasswordChange?: boolean } = {}): Promise<SessionUser> {
    const user = await getSessionUser(token, executor, options.lock ?? false);
    if (!user) throw new AuthError("ログインが必要です。ログイン状態が無効または期限切れです。", "UNAUTHENTICATED", 401);
    if (user.password_change_required && !options.allowPasswordChange) {
        throw new AuthError("初期パスワードを変更してから利用してください。", "PASSWORD_CHANGE_REQUIRED", 403);
    }
    requireRole(user, roles);
    return user;
}

export async function logoutSession(token: string | null, executor: Executor = getDatabasePool()) {
    if (validSessionToken(token)) await executor.query("DELETE FROM public.wg_auth_session WHERE token_hash = $1", [sessionHash(token)]);
}

export async function attemptPasswordChange(client: PoolClient, token: string, currentPassword: string, password: string) {
    await lockStaffManagement(client);
    const user = await requireSession(token, ALL_ROLES, client, { lock: true, allowPasswordChange: true });
    const row = await credentialRow(client, "tanto_code", user.tanto_code);
    if (!row) throw new AuthError("ログインが必要です。", "UNAUTHENTICATED", 401);
    if (row.auth_provider === "ad") throw new InputError("ADアカウントのパスワードは本アプリでは変更できません。AD側で変更してください。");
    if (row.password_hash === null) throw new Error("Local account has no password hash");
    const matches = await verifyPassword(currentPassword, row.password_hash);
    if (row.locked) return false;
    if (!matches) { await failedAttempt(client, row); return false; }
    if (await verifyPassword(password, row.password_hash)) throw new InputError("新しいパスワードは現在のパスワードと異なるものにしてください。");
    await setStaffPassword(client, user.tanto_code, password, user.tanto_code, false);
    return true;
}

export async function changeOwnPassword(token: string | null, currentPassword: string, password: string) {
    if (!validSessionToken(token)) throw new AuthError("ログインが必要です。", "UNAUTHENTICATED", 401);
    const changed = await passwordWork(() => inTransaction((client) => attemptPasswordChange(client, token, currentPassword, password)));
    if (!changed) throw new InputError("現在のパスワードが正しくないか、確認が一時停止されています。15分待つか管理者に確認してください。");
}
