import "server-only";
import type { Pool, PoolClient } from "pg";
import { getDatabasePool } from "./customizations-db.server.ts";
import { InputError } from "./customizations.ts";
import { hashPassword } from "./password.server.ts";
import type { AdIdentity } from "./ad.server.ts";
import { requireRole, type AuthProvider, type SessionUser, type StaffInput, type StaffRow } from "./staff.ts";

type Executor = Pool | PoolClient;
const SELECT_STAFF = `
    SELECT tanto_code, logon_id, tanto_name, tanto_name_kana, mail_address, contact, remarks,
        valid_from::text, valid_until::text, role, auth_provider, del_flg::text, password_change_required,
        record_version::text AS version,
        to_jsonb(locked_until) #>> '{}' AS locked_until,
        COALESCE(locked_until > CLOCK_TIMESTAMP(), false) AS login_locked,
        to_jsonb(last_login_at) #>> '{}' AS last_login_at,
        to_jsonb(ins_date) #>> '{}' AS ins_date, ins_user,
        to_jsonb(upd_date) #>> '{}' AS upd_date, upd_user
    FROM public.m_tanto
`;
const PROFILE_FIELDS = [
    "logon_id", "tanto_name", "tanto_name_kana", "mail_address", "contact", "remarks",
    "valid_from", "valid_until", "role", "del_flg"
] as const;
const LABELS: Record<string, string> = {
    tanto_code: "担当者コード", logon_id: "ログオンID", tanto_name: "担当者名", tanto_name_kana: "担当者名（カナ）",
    mail_address: "メールアドレス", contact: "連絡先", remarks: "備考",
    valid_from: "有効期間開始日", valid_until: "有効期間終了日", role: "権限", del_flg: "状態"
};

export async function lockStaffManagement(client: PoolClient) {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('CustomizeManager:staff-management', 0))");
}

export async function listStaff(executor: Executor = getDatabasePool()): Promise<StaffRow[]> {
    return (await executor.query<StaffRow>(`${SELECT_STAFF} ORDER BY tanto_code`)).rows;
}

export async function getStaff(code: string, executor: Executor = getDatabasePool(), lock = false): Promise<StaffRow> {
    const row = (await executor.query<StaffRow>(`${SELECT_STAFF} WHERE tanto_code = $1${lock ? " FOR UPDATE" : ""}`, [code])).rows[0];
    if (!row) throw new InputError("担当者が見つかりません。再取得してください。", 404);
    return row;
}

async function history(client: PoolClient, code: string, actor: string, field: string, label: string,
    oldValue: string | null, newValue: string | null) {
    if (oldValue === newValue) return;
    await client.query(`
        INSERT INTO public.wg_cust_change_history
            (entity_type, entity_id, master_type_code, field_name, field_label, old_value, new_value, changed_by)
        VALUES ('master', $1, 'staff', $2, $3, $4, $5, $6)
    `, [code, field, label, oldValue, newValue, actor]);
}

async function revokeStaffSessions(client: PoolClient, code: string) {
    await client.query("DELETE FROM public.wg_auth_session WHERE tanto_code = $1", [code]);
}

async function insertStaff(client: PoolClient, input: StaffInput, actor: string | null, forceChange: boolean,
    provider: AuthProvider = "local") {
    if (provider === "local" && !input.password) throw new InputError("初期パスワードを設定してください。");
    let code = input.tanto_code;
    if (!code) {
        const next = (await client.query<{ code: string }>(`
            WITH used AS MATERIALIZED (
                SELECT tanto_code::bigint AS number
                FROM public.m_tanto WHERE tanto_code ~ '^[0-9]{10}$'
            ), candidates AS (
                SELECT 0::bigint AS number
                UNION ALL
                SELECT number + 1 FROM used WHERE number < 9999999999
            )
            SELECT LPAD(c.number::text, 10, '0') AS code
            FROM candidates c
            WHERE NOT EXISTS (SELECT 1 FROM used u WHERE u.number = c.number)
            ORDER BY c.number LIMIT 1
        `)).rows[0];
        if (!next) throw new InputError("担当者コードの自動採番範囲（0000000000〜9999999999）を使い切っています。", 409);
        code = next.code;
    }
    const registeredBy = actor ?? code;
    const hash = provider === "local" && input.password ? await hashPassword(input.password) : null;
    const values = [code, ...PROFILE_FIELDS.map((field) => input[field]), provider, hash, forceChange, registeredBy];
    await client.query(`
        INSERT INTO public.m_tanto (tanto_code, ${PROFILE_FIELDS.join(", ")}, auth_provider, password_hash, password_change_required, ins_user)
        VALUES (${values.map((_, index) => `$${index + 1}`).join(", ")})
    `, values);
    for (const field of ["tanto_code", ...PROFILE_FIELDS] as const) {
        await history(client, code, registeredBy, field, LABELS[field], null, field === "tanto_code" ? code : input[field]);
    }
    await history(client, code, registeredBy, "auth_provider", "認証", null, provider === "ad" ? "AD" : "ローカル");
    if (provider === "local") {
        await history(client, code, registeredBy, "password", "パスワード", null,
            forceChange ? "初期設定（本人による変更が必要）" : "初回管理者設定");
    }
    return getStaff(code, client);
}

export async function registerAdStaff(client: PoolClient, identity: AdIdentity): Promise<StaffRow> {
    await lockStaffManagement(client);
    const existing = (await client.query<{ tanto_code: string }>(`
        SELECT tanto_code FROM public.m_tanto WHERE LOWER(logon_id) = LOWER($1) FOR UPDATE
    `, [identity.logonId])).rows[0];
    if (existing) return getStaff(existing.tanto_code, client);
    const administrator = await client.query(`
        SELECT 1 FROM public.m_tanto
        WHERE auth_provider = 'local' AND role = 'admin' AND del_flg = 0 AND valid_from <= CURRENT_DATE
            AND (valid_until IS NULL OR valid_until >= CURRENT_DATE) LIMIT 1
    `);
    if (!administrator.rowCount) {
        throw new InputError("ADユーザーの自動登録には、有効なローカル管理者が必要です。先に管理者を作成・確認してください。", 503);
    }
    const today = (await client.query<{ today: string }>("SELECT CURRENT_DATE::text AS today")).rows[0].today;
    return insertStaff(client, {
        tanto_code: "", logon_id: identity.logonId, tanto_name: identity.name, tanto_name_kana: null,
        mail_address: identity.mail, contact: null, remarks: null, valid_from: today, valid_until: null,
        role: "editor", del_flg: "0", version: null, password: null
    }, null, false, "ad");
}

export async function createInitialAdministrator(client: PoolClient, input: StaffInput): Promise<StaffRow> {
    await lockStaffManagement(client);
    const count = (await client.query<{ count: number }>("SELECT COUNT(*)::integer AS count FROM public.m_tanto")).rows[0].count;
    if (count !== 0) throw new InputError("初回管理者は既に作成されています。担当者マスタ、または管理者パスワード再設定コマンドを使用してください。", 409);
    const today = (await client.query<{ today: string }>("SELECT CURRENT_DATE::text AS today")).rows[0].today;
    return insertStaff(client, { ...input, role: "admin", del_flg: "0", valid_from: today, valid_until: null }, null, false);
}

export async function saveStaff(client: PoolClient, input: StaffInput, actor: SessionUser, creating: boolean): Promise<StaffRow> {
    requireRole(actor, ["admin"]);
    await lockStaffManagement(client);
    const duplicate = await client.query(`
        SELECT 1 FROM public.m_tanto WHERE
            (LOWER(logon_id) = LOWER($1) AND tanto_code <> $2)
            OR ($3::boolean AND LOWER(tanto_code) = LOWER($2)) LIMIT 1
    `, [input.logon_id, input.tanto_code, creating]);
    if (duplicate.rowCount) throw new InputError("同じ担当者コードまたはログオンIDが既に登録されています。", 409);
    if (creating) return insertStaff(client, input, actor.tanto_code, true);
    const previous = await getStaff(input.tanto_code, client, true);
    if (previous.version !== input.version) throw new InputError("担当者情報が更新されています。再取得してください。", 409);
    if (previous.auth_provider === "ad" && input.logon_id !== previous.logon_id) {
        throw new InputError("ADアカウントのログオンIDは本アプリでは変更できません。AD側の変更は管理者に確認してください。");
    }
    const today = (await client.query<{ today: string }>("SELECT CURRENT_DATE::text AS today")).rows[0].today;
    const activeAdmin = (row: Pick<StaffInput, "role" | "del_flg" | "valid_from" | "valid_until">) =>
        row.role === "admin" && row.del_flg === "0" && row.valid_from <= today &&
        (row.valid_until === null || row.valid_until >= today);
    if (activeAdmin(previous) && !activeAdmin(input)) {
        const admins = (await client.query<{ count: number }>(`
            SELECT COUNT(*)::integer AS count FROM public.m_tanto
            WHERE role = 'admin' AND del_flg = 0 AND valid_from <= CURRENT_DATE
                AND (valid_until IS NULL OR valid_until >= CURRENT_DATE)
                AND ($1 <> 'local' OR auth_provider = 'local')
        `, [previous.auth_provider])).rows[0].count;
        if (admins <= 1) throw new InputError("最後の有効な管理者を無効化・権限変更・期間外にすることはできません。ローカル管理者も最低1人必要です。", 409);
    }
    const changed = PROFILE_FIELDS.filter((field) => input[field] !== previous[field]);
    if (!changed.length) return previous;
    const accessChanged = changed.some((field) => ["logon_id", "role", "del_flg", "valid_from", "valid_until"].includes(field));
    const values = changed.map((field) => input[field]);
    await client.query(`
        UPDATE public.m_tanto SET ${changed.map((field, index) => `${field} = $${index + 1}`).join(", ")},
            record_version = record_version + 1, auth_version = auth_version + $${values.length + 1}::integer,
            upd_date = LOCALTIMESTAMP, upd_user = $${values.length + 2}
        WHERE tanto_code = $${values.length + 3}
    `, [...values, accessChanged ? 1 : 0, actor.tanto_code, input.tanto_code]);
    if (accessChanged) await revokeStaffSessions(client, input.tanto_code);
    for (const field of changed) await history(client, input.tanto_code, actor.tanto_code, field, LABELS[field], previous[field], input[field]);
    return getStaff(input.tanto_code, client);
}

export async function setStaffPassword(client: PoolClient, code: string, password: string, actor: string,
    forceChange: boolean, expectedVersion?: string): Promise<StaffRow> {
    const row = await getStaff(code, client, true);
    if (expectedVersion !== undefined && row.version !== expectedVersion) throw new InputError("担当者情報が更新されています。再取得してください。", 409);
    if (row.auth_provider === "ad") throw new InputError("ADアカウントのパスワードは本アプリでは変更できません。AD側で変更してください。");
    const hash = await hashPassword(password);
    await client.query(`
        UPDATE public.m_tanto SET password_hash = $2, password_change_required = $3,
            auth_version = auth_version + 1, record_version = record_version + 1,
            failed_attempts = 0, locked_until = NULL, upd_date = LOCALTIMESTAMP, upd_user = $4
        WHERE tanto_code = $1
    `, [code, hash, forceChange, actor]);
    await revokeStaffSessions(client, code);
    await history(client, code, actor, "password", "パスワード", "設定済み", forceChange ? "管理者による再設定（本人による変更が必要）" : "本人変更");
    return getStaff(code, client);
}

export async function resetStaffPassword(client: PoolClient, code: string, password: string, version: string, actor: SessionUser) {
    requireRole(actor, ["admin"]);
    await lockStaffManagement(client);
    return setStaffPassword(client, code, password, actor.tanto_code, true, version);
}

export async function unlockStaff(client: PoolClient, code: string, version: string, actor: SessionUser) {
    requireRole(actor, ["admin"]);
    await lockStaffManagement(client);
    const row = await getStaff(code, client, true);
    if (row.version !== version) throw new InputError("担当者情報が更新されています。再取得してください。", 409);
    const changed = await client.query(`
        UPDATE public.m_tanto SET failed_attempts = 0, locked_until = NULL,
            record_version = record_version + 1, upd_date = LOCALTIMESTAMP, upd_user = $3
        WHERE tanto_code = $1 AND record_version = $2 AND (failed_attempts <> 0 OR locked_until IS NOT NULL)
    `, [code, version, actor.tanto_code]);
    if (changed.rowCount) await history(client, code, actor.tanto_code, "login_lock", "ログイン停止", "停止または失敗回数あり", "解除");
    return getStaff(code, client);
}
