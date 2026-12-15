import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import {
    getDatabasePool, updateRecord
} from "../app/lib/customizations-db.server.ts";
import {
    attemptLogin, attemptPasswordChange, getSessionUser, logoutSession, requireSession
} from "../app/lib/auth.server.ts";
import {
    createInitialAdministrator, getStaff, listStaff, resetStaffPassword, saveStaff, setStaffPassword
} from "../app/lib/staff-db.server.ts";
import { hashPassword, sessionHash, verifyPassword } from "../app/lib/password.server.ts";
import {
    AuthError, SESSION_SECONDS, parseLogin, parsePasswordChange, parseStaff, passwordValue,
    type SessionUser, type StaffInput, type StaffRow
} from "../app/lib/staff.ts";
import { InputError } from "../app/lib/customizations.ts";
import { transportPolicy } from "../app/lib/transport.ts";

const secret = () => `Test-only-${randomBytes(18).toString("base64url")}`;
const authFailure = (error: unknown) => error instanceof AuthError && error.status === 401;
const forbidden = (error: unknown) => error instanceof AuthError && error.status === 403;

test("production HTTP requires explicit server opt-in and never removes session or origin protection", () => {
    assert.deepEqual(transportPolicy(true, undefined), { allowHttp: false, secureCookie: true });
    assert.deepEqual(transportPolicy(true, "0"), { allowHttp: false, secureCookie: true });
    assert.deepEqual(transportPolicy(true, "1"), { allowHttp: true, secureCookie: false });
    assert.deepEqual(transportPolicy(false, undefined), { allowHttp: true, secureCookie: false });
    assert.throws(() => transportPolicy(true, "true"));
});

function profile(row: StaffRow, patch: Partial<StaffInput> = {}): StaffInput {
    return {
        tanto_code: row.tanto_code, logon_id: row.logon_id, tanto_name: row.tanto_name,
        tanto_name_kana: row.tanto_name_kana, mail_address: row.mail_address, contact: row.contact, remarks: row.remarks,
        valid_from: row.valid_from, valid_until: row.valid_until, role: row.role, del_flg: row.del_flg,
        version: row.version, password: null, ...patch
    };
}

test("password and staff validation enforce policy without accepting a client-provided role during login", () => {
    assert.equal(passwordValue("abcde"), "abcde");
    assert.equal([...passwordValue("あ".repeat(128))].length, 128);
    assert.throws(() => passwordValue("abcd"), InputError);
    assert.throws(() => passwordValue("a".repeat(129)), InputError);
    assert.throws(() => passwordValue("\ud800" + "a".repeat(20)), InputError);
    const password = "  passphrase with retained spaces  ";
    assert.equal(parseLogin({ logonId: "EDITOR", password }).password, password);
    assert.equal(parseLogin({ logonId: "EDITOR", password }).logonId, "editor");
    assert.throws(() => parseLogin({ logonId: "editor", password, role: "admin" }), InputError);
    assert.equal(parsePasswordChange({ currentPassword: password, password: "abcde", passwordConfirm: "abcde" }).password, "abcde");
    assert.throws(() => parsePasswordChange({ currentPassword: password, password: "abcde", passwordConfirm: "abcdf" }), InputError);
    const staffInput = {
        tanto_code: "test", logon_id: "test", tanto_name: "Test", valid_from: "2026-12-02", valid_until: null,
        role: "viewer", del_flg: "0", password: "abcde", passwordConfirm: "abcde"
    };
    assert.equal(parseStaff(staffInput, true).password, "abcde");
    assert.throws(() => parseStaff({ ...staffInput, password: "abcd", passwordConfirm: "abcd" }, true), InputError);
    assert.throws(() => parseStaff({
        tanto_code: "test", logon_id: "test", tanto_name: "Test", valid_from: "2026-12-02", valid_until: "2026-12-01",
        role: "viewer", del_flg: "0", password, passwordConfirm: password
    }, true), InputError);
});

test("passwords use unique salted hashes and reject corrupt stored hashes rather than falling back", async () => {
    const password = secret();
    const first = await hashPassword(password);
    const second = await hashPassword(password);
    assert.notEqual(first, second);
    assert.equal(await verifyPassword(password, first), true);
    assert.equal(await verifyPassword(secret(), first), false);
    await assert.rejects(() => verifyPassword(password, "plain-text-or-invalid-hash"));
});

test("blank staff codes request auto-numbering only on creation; manual codes and edit requirements are preserved", () => {
    const fields = {
        logon_id: "test", tanto_name: "Test", valid_from: "2026-12-02", valid_until: null,
        role: "viewer", del_flg: "0"
    };
    const input = { ...fields, password: "abcde", passwordConfirm: "abcde" };
    for (const code of [undefined, null, "", "  "]) {
        assert.equal(parseStaff({ ...input, tanto_code: code }, true).tanto_code, "");
    }
    assert.equal(parseStaff({ ...input, tanto_code: "04196" }, true).tanto_code, "04196");
    assert.equal(parseStaff({ ...input, tanto_code: "0000000000" }, true).tanto_code, "0000000000");
    assert.throws(() => parseStaff({ ...input, tanto_code: "12345678901" }, true), InputError);
    assert.throws(() => parseStaff({ ...input, tanto_code: 0 }, true), InputError);
    assert.throws(() => parseStaff({ ...fields, tanto_code: "", version: "1" }, false), InputError);
});

test("staff login, lockout, permissions, password change and revocation work in the real DB without persisting test accounts", {
    skip: process.env.CUSTOMIZE_MANAGER_DB_TESTS !== "1"
}, async () => {
    const pool = getDatabasePool();
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5s'");
        const baseline = (await client.query(`
            SELECT (SELECT COUNT(*) FROM public.m_tanto)::text AS staff,
                (SELECT COUNT(*) FROM public.wg_auth_session)::text AS sessions,
                (SELECT COUNT(*) FROM public.wg_cust_change_history)::text AS history
        `)).rows[0];
        const dates = (await client.query<{ today: string; yesterday: string }>(`
            SELECT CURRENT_DATE::text AS today, (CURRENT_DATE - 1)::text AS yesterday
        `)).rows[0];
        const suffix = randomBytes(3).toString("hex");
        const adminPassword = secret();
        const editorPassword = secret();
        const viewerPassword = secret();
        const input = (prefix: string, role: SessionUser["role"], password: string) => parseStaff({
            tanto_code: `${prefix}${suffix}`, logon_id: `${prefix}${suffix}`.toLowerCase(), tanto_name: `Rollback ${role}`,
            valid_from: dates.today, valid_until: null, role, del_flg: "0", password, passwordConfirm: password
        }, true);
        const adminInput = input("TA", "admin", adminPassword);
        let admin: StaffRow;
        if (baseline.staff === "0") {
            admin = await createInitialAdministrator(client, { ...adminInput, tanto_code: "" });
            assert.equal(admin.tanto_code, "0000000000");
            assert.equal(admin.ins_user, admin.tanto_code);
        } else {
            admin = await saveStaff(client, adminInput, {
                tanto_code: adminInput.tanto_code, logon_id: adminInput.logon_id, tanto_name: adminInput.tanto_name,
                role: "admin", password_change_required: false
            }, true);
            admin = await setStaffPassword(client, admin.tanto_code, adminPassword, admin.tanto_code, false);
        }
        await assert.rejects(() => createInitialAdministrator(client, adminInput), (error: unknown) => error instanceof InputError && error.status === 409);
        const occupied = new Set((await client.query<{ tanto_code: string }>(
            "SELECT tanto_code FROM public.m_tanto WHERE tanto_code ~ '^[0-9]{10}$'"
        )).rows.map((row) => row.tanto_code));
        if (!occupied.has("9999999999")) {
            await saveStaff(client, { ...input("TX", "viewer", secret()), tanto_code: "9999999999", del_flg: "1" }, admin, true);
            occupied.add("9999999999");
        }
        let number = 0;
        const nextCode = () => {
            while (occupied.has(String(number).padStart(10, "0"))) number += 1;
            return String(number).padStart(10, "0");
        };
        const reserved = nextCode();
        await saveStaff(client, { ...input("TR", "viewer", secret()), tanto_code: reserved, del_flg: "1" }, admin, true);
        occupied.add(reserved);
        for (const prefix of ["TB", "TC"]) {
            const expected = nextCode();
            const automatic = await saveStaff(client, { ...input(prefix, "viewer", secret()), tanto_code: "" }, admin, true);
            assert.equal(automatic.tanto_code, expected);
            assert.equal(automatic.ins_user, admin.tanto_code);
            occupied.add(automatic.tanto_code);
        }
        const editor = await saveStaff(client, input("TE", "editor", editorPassword), admin, true);
        const viewer = await saveStaff(client, input("TV", "viewer", viewerPassword), admin, true);
        const adminLogin = await attemptLogin(client, { logonId: admin.logon_id.toUpperCase(), password: adminPassword });
        assert.ok(adminLogin.ok);
        assert.equal((await requireSession(adminLogin.token, ["admin"], client)).tanto_code, admin.tanto_code);
        const ttl = (await client.query<{ seconds: string; token_hash: string }>(`
            SELECT EXTRACT(EPOCH FROM expires_at - created_at)::text AS seconds, token_hash
            FROM public.wg_auth_session WHERE token_hash = $1
        `, [sessionHash(adminLogin.token)])).rows[0];
        assert.equal(Number(ttl.seconds), SESSION_SECONDS);
        assert.notEqual(ttl.token_hash, adminLogin.token);
        const editorInitial = await attemptLogin(client, { logonId: editor.logon_id, password: editorPassword });
        assert.ok(editorInitial.ok);
        assert.equal(editorInitial.user.password_change_required, true);
        await assert.rejects(() => requireSession(editorInitial.token, ["editor"], client), (error: unknown) =>
            error instanceof AuthError && error.code === "PASSWORD_CHANGE_REQUIRED");
        const editorNew = secret();
        assert.equal(await attemptPasswordChange(client, editorInitial.token, editorPassword, editorNew), true);
        assert.equal(await getSessionUser(editorInitial.token, client), null);
        const editorLogin = await attemptLogin(client, { logonId: editor.logon_id, password: editorNew });
        assert.ok(editorLogin.ok);
        assert.equal((await requireSession(editorLogin.token, ["editor"], client)).role, "editor");
        await assert.rejects(() => requireSession(editorLogin.token, ["admin"], client), forbidden);
        await assert.rejects(() => updateRecord(client, {
            product: "001", identifier: "MR", bodyId: "1", headerVersion: "1", bodyVersion: "1", header: {}, body: {}
        }, { ...viewer, password_change_required: false }), forbidden);
        const beforeVersion = (await getStaff(editor.tanto_code, client)).version;
        for (let attempt = 1; attempt <= 5; attempt += 1) {
            assert.equal((await attemptLogin(client, { logonId: editor.logon_id, password: secret() })).ok, false);
            const state = (await client.query("SELECT failed_attempts, locked_until IS NOT NULL AS locked FROM public.m_tanto WHERE tanto_code = $1", [editor.tanto_code])).rows[0];
            assert.equal(state.failed_attempts, attempt);
            assert.equal(state.locked, attempt === 5);
            if (attempt === 5) {
                const duration = (await client.query<{ remaining: string }>(`
                    SELECT EXTRACT(EPOCH FROM locked_until - CLOCK_TIMESTAMP())::text AS remaining
                    FROM public.m_tanto WHERE tanto_code = $1
                `, [editor.tanto_code])).rows[0].remaining;
                assert.ok(Number(duration) > 890 && Number(duration) <= 900);
            }
        }
        assert.equal((await attemptLogin(client, { logonId: editor.logon_id, password: editorNew })).ok, false);
        assert.equal((await getStaff(editor.tanto_code, client)).version, beforeVersion);
        await client.query("UPDATE public.m_tanto SET locked_until = CLOCK_TIMESTAMP() - INTERVAL '1 second' WHERE tanto_code = $1", [editor.tanto_code]);
        const unlocked = await attemptLogin(client, { logonId: editor.logon_id, password: editorNew });
        assert.ok(unlocked.ok);
        const changedRole = await saveStaff(client, profile(await getStaff(editor.tanto_code, client), { role: "viewer" }), admin, false);
        assert.equal(await getSessionUser(unlocked.token, client), null);
        const afterRoleLogin = await attemptLogin(client, { logonId: editor.logon_id, password: editorNew });
        assert.ok(afterRoleLogin.ok);
        await assert.rejects(() => requireSession(afterRoleLogin.token, ["editor"], client), forbidden);
        await logoutSession(afterRoleLogin.token, client);
        await assert.rejects(() => requireSession(afterRoleLogin.token, ["viewer"], client), authFailure);
        const resetPassword = secret();
        await resetStaffPassword(client, editor.tanto_code, resetPassword, changedRole.version, admin);
        assert.equal(await getSessionUser(editorLogin.token, client), null);
        assert.equal((await attemptLogin(client, { logonId: editor.logon_id, password: editorNew })).ok, false);
        const resetLogin = await attemptLogin(client, { logonId: editor.logon_id, password: resetPassword });
        assert.ok(resetLogin.ok);
        assert.equal(resetLogin.user.password_change_required, true);
        const duplicate = input("TD", "viewer", secret());
        await assert.rejects(() => saveStaff(client, { ...duplicate, logon_id: admin.logon_id.toUpperCase() }, admin, true),
            (error: unknown) => error instanceof InputError && error.status === 409);
        if (baseline.staff === "0") {
            await assert.rejects(() => saveStaff(client, profile(admin, { del_flg: "1" }), admin, false),
                (error: unknown) => error instanceof InputError && error.status === 409);
        }
        await saveStaff(client, profile(viewer, { valid_from: dates.yesterday, valid_until: dates.yesterday }), admin, false);
        assert.equal((await attemptLogin(client, { logonId: viewer.logon_id, password: viewerPassword })).ok, false);
        await client.query(`
            UPDATE public.wg_auth_session SET created_at = CLOCK_TIMESTAMP() - INTERVAL '1 hour',
                expires_at = CLOCK_TIMESTAMP() - INTERVAL '1 second' WHERE token_hash = $1
        `, [sessionHash(adminLogin.token)]);
        await assert.rejects(() => requireSession(adminLogin.token, ["admin"], client), authFailure);
        const publicRows = await listStaff(client);
        assert.ok(publicRows.every((row) => !Object.hasOwn(row, "password_hash") && !Object.hasOwn(row, "auth_version")));
        const audit = (await client.query<{ old_value: string | null; new_value: string | null }>(`
            SELECT old_value, new_value FROM public.wg_cust_change_history
            WHERE master_type_code = 'staff' AND entity_id = ANY($1)
        `, [[admin.tanto_code, editor.tanto_code, viewer.tanto_code]])).rows;
        const serialized = JSON.stringify(audit);
        assert.ok(!serialized.includes("$scrypt$") && ![adminPassword, editorPassword, viewerPassword, editorNew, resetPassword]
            .some((password) => serialized.includes(password)));
        await client.query("ROLLBACK");
        const after = (await client.query(`
            SELECT (SELECT COUNT(*) FROM public.m_tanto)::text AS staff,
                (SELECT COUNT(*) FROM public.wg_auth_session)::text AS sessions,
                (SELECT COUNT(*) FROM public.wg_cust_change_history)::text AS history
        `)).rows[0];
        assert.deepEqual(after, baseline);
    } finally {
        await client.query("ROLLBACK");
        client.release();
        await pool.end();
    }
});
