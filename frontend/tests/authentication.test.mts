import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { test } from "node:test";
import type { ConnectionOptions } from "node:tls";
import { Client, InvalidCredentialsError, type DN, type SearchOptions, type SearchResult } from "ldapts";
import { authenticateAd, type AdIdentity } from "../app/lib/ad.server.ts";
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

const AD_ENVIRONMENT = {
    CUSTOMIZE_MANAGER_AD_URL: "ldaps://directory.example.test:636",
    CUSTOMIZE_MANAGER_AD_DOMAIN: "EXAMPLE",
    CUSTOMIZE_MANAGER_AD_BASE_DN: "DC=example,DC=test"
};
const AD_ENTRY = { dn: "CN=AD User,DC=example,DC=test", sAMAccountName: "ad_user", displayName: "AD User", mail: "ad_user@example.test" };

test("AD login authenticates once with the unchanged password, looks up the same user, and closes the connection", async (context) => {
    const raw = "  decompose\u0301d-password  ";
    const login = parseLogin({ logonId: "AD_USER", password: raw });
    const bound: string[][] = [];
    context.mock.method(Client.prototype, "bind", async (name: string, password: string) => { bound.push([name, password]); });
    const search = context.mock.method(Client.prototype, "search", async (base: DN | string, options?: SearchOptions): Promise<SearchResult> => {
        assert.equal(base, AD_ENVIRONMENT.CUSTOMIZE_MANAGER_AD_BASE_DN);
        assert.equal(options?.filter?.toString(), "(&(objectCategory=person)(objectClass=user)(sAMAccountName=ad_user))");
        return { searchEntries: [AD_ENTRY], searchReferences: [] };
    });
    const unbind = context.mock.method(Client.prototype, "unbind", async () => {});
    assert.deepEqual(await authenticateAd(login, AD_ENVIRONMENT), {
        logonId: "ad_user", name: "AD User", mail: "ad_user@example.test"
    });
    assert.deepEqual(bound, [["EXAMPLE\\ad_user", raw]]);
    assert.equal(search.mock.callCount(), 1);
    assert.equal(unbind.mock.callCount(), 1);
});

test("AD credential rejection is not retried and infrastructure errors are explicit, without exposing credentials", async (context) => {
    const password = secret();
    let failure: Error = new InvalidCredentialsError();
    const bind = context.mock.method(Client.prototype, "bind", async () => { throw failure; });
    const search = context.mock.method(Client.prototype, "search", async (): Promise<SearchResult> => {
        throw new Error("Rejected credentials must not reach a directory search");
    });
    const unbind = context.mock.method(Client.prototype, "unbind", async () => {});
    const messages: unknown[][] = [];
    context.mock.method(console, "error", (...values: unknown[]) => { messages.push(values); });
    assert.equal(await authenticateAd({ logonId: "ad_user", password }, AD_ENVIRONMENT), null);
    assert.equal(bind.mock.callCount(), 1);
    assert.equal(search.mock.callCount(), 0);
    failure = new Error(`Network detail not for the response: ${password}`);
    await assert.rejects(() => authenticateAd({ logonId: "ad_user", password }, AD_ENVIRONMENT),
        (error: unknown) => error instanceof InputError && error.status === 503 && !error.message.includes(password));
    assert.equal(unbind.mock.callCount(), 2);
    assert.ok(!JSON.stringify(messages).includes(password));
});

test("LDAP uses validated StartTLS unless insecure LDAP is explicitly enabled, and never binds after a TLS failure", async (context) => {
    const steps: string[] = [];
    let tlsFailure = false;
    context.mock.method(console, "error", () => {});
    context.mock.method(Client.prototype, "startTLS", async (options?: ConnectionOptions) => {
        steps.push("tls");
        assert.equal(options?.rejectUnauthorized, true);
        assert.equal(options?.minVersion, "TLSv1.2");
        if (tlsFailure) throw new Error("TLS unavailable");
    });
    context.mock.method(Client.prototype, "bind", async () => { steps.push("bind"); });
    context.mock.method(Client.prototype, "search", async (): Promise<SearchResult> => ({
        searchEntries: [AD_ENTRY], searchReferences: []
    }));
    context.mock.method(Client.prototype, "unbind", async () => { steps.push("unbind"); });
    const environment = { ...AD_ENVIRONMENT, CUSTOMIZE_MANAGER_AD_URL: "ldap://directory.example.test:389" };
    await authenticateAd({ logonId: "ad_user", password: secret() }, environment);
    assert.deepEqual(steps, ["tls", "bind", "unbind"]);
    steps.length = 0;
    await authenticateAd({ logonId: "ad_user", password: secret() }, { ...environment, CUSTOMIZE_MANAGER_AD_ALLOW_INSECURE: "1" });
    assert.deepEqual(steps, ["bind", "unbind"]);
    steps.length = 0;
    tlsFailure = true;
    await assert.rejects(() => authenticateAd({ logonId: "ad_user", password: secret() }, environment),
        (error: unknown) => error instanceof InputError && error.status === 503);
    assert.deepEqual(steps, ["tls", "unbind"]);
});

test("LDAP and StartTLS begin with LDAP packets rather than unintended implicit TLS", async (context) => {
    context.mock.method(console, "error", () => {});
    const packets: number[] = [];
    const server = createServer((socket) => {
        socket.once("data", (packet) => { packets.push(packet[0]); socket.destroy(); });
    });
    await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    try {
        const address = server.address();
        assert.ok(address && typeof address !== "string");
        for (const insecure of ["1", "0"]) {
            await assert.rejects(() => authenticateAd({ logonId: "ad_user", password: secret() }, {
                ...AD_ENVIRONMENT, CUSTOMIZE_MANAGER_AD_URL: `ldap://127.0.0.1:${address.port}`,
                CUSTOMIZE_MANAGER_AD_ALLOW_INSECURE: insecure
            }), (error: unknown) => error instanceof InputError && error.status === 503);
        }
        assert.deepEqual(packets, [0x30, 0x30]);
    } finally {
        await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
});

test("AD login rejects missing or unsafe configuration, blank credentials, and mismatched directory identities", async (context) => {
    const bind = context.mock.method(Client.prototype, "bind", async () => {});
    let result: SearchResult = { searchEntries: [{ ...AD_ENTRY, sAMAccountName: "someone_else" }], searchReferences: [] };
    context.mock.method(Client.prototype, "search", async () => result);
    context.mock.method(Client.prototype, "unbind", async () => {});
    const login = { logonId: "ad_user", password: secret() };
    for (const environment of [
        {}, { ...AD_ENVIRONMENT, CUSTOMIZE_MANAGER_AD_URL: "https://directory.example.test" },
        { ...AD_ENVIRONMENT, CUSTOMIZE_MANAGER_AD_URL: "ldap://account:secret@directory.example.test" },
        { ...AD_ENVIRONMENT, CUSTOMIZE_MANAGER_AD_ALLOW_INSECURE: "true" }
    ]) {
        await assert.rejects(() => authenticateAd(login, environment),
            (error: unknown) => error instanceof InputError && error.status === 503);
    }
    await assert.rejects(() => authenticateAd({ ...login, password: "" }, AD_ENVIRONMENT), InputError);
    await assert.rejects(() => authenticateAd({ ...login, logonId: "ad_user@elsewhere.test" }, AD_ENVIRONMENT), InputError);
    assert.equal(bind.mock.callCount(), 0);
    assert.equal(await authenticateAd(login, AD_ENVIRONMENT), null);
    result = { searchEntries: [], searchReferences: [] };
    assert.equal(await authenticateAd(login, AD_ENVIRONMENT), null);
    result = { searchEntries: [AD_ENTRY, AD_ENTRY], searchReferences: [] };
    await assert.rejects(() => authenticateAd(login, AD_ENVIRONMENT),
        (error: unknown) => error instanceof InputError && error.status === 503);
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
                role: "admin", auth_provider: "local", password_change_required: false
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
        const neverAd = async () => { throw new Error("Local or disabled accounts must not contact AD"); };
        assert.equal((await attemptLogin(client, { logonId: admin.logon_id, password: secret() }, null, neverAd)).ok, false);
        const preservedAdmin = await attemptLogin(client, { logonId: admin.logon_id, password: adminPassword }, null, neverAd);
        assert.ok(preservedAdmin.ok);
        assert.equal(preservedAdmin.user.auth_provider, "local");
        assert.equal(preservedAdmin.user.role, "admin");
        const adIdentity: AdIdentity = { logonId: `ad_${suffix}`, name: "Rollback AD editor", mail: null };
        const adPassword = "AD-decompose\u0301d-password";
        const adCredentials = parseLogin({ logonId: adIdentity.logonId, password: adPassword });
        const verifyAd = async (login: { logonId: string; password: string }) => {
            assert.equal(login.password, adPassword);
            return adIdentity;
        };
        assert.equal((await attemptLogin(client, adCredentials, null, async () => null)).ok, false);
        assert.equal((await client.query("SELECT COUNT(*)::integer AS count FROM public.m_tanto WHERE logon_id = $1", [adIdentity.logonId])).rows[0].count, 0);
        const adLogin = await attemptLogin(client, adCredentials, null, verifyAd);
        assert.ok(adLogin.ok);
        assert.equal(adLogin.user.auth_provider, "ad");
        assert.equal(adLogin.user.role, "editor");
        assert.equal(adLogin.user.password_change_required, false);
        assert.equal((await requireSession(adLogin.token, ["editor"], client)).tanto_code, adLogin.user.tanto_code);
        await assert.rejects(() => requireSession(adLogin.token, ["admin"], client), forbidden);
        const adStored = (await client.query("SELECT password_hash FROM public.m_tanto WHERE tanto_code = $1", [adLogin.user.tanto_code])).rows[0];
        assert.equal(adStored.password_hash, null);
        const adAgain = await attemptLogin(client, adCredentials, null, verifyAd);
        assert.ok(adAgain.ok);
        assert.equal(adAgain.user.tanto_code, adLogin.user.tanto_code);
        assert.equal((await client.query("SELECT COUNT(*)::integer AS count FROM public.m_tanto WHERE logon_id = $1", [adIdentity.logonId])).rows[0].count, 1);
        assert.equal((await attemptLogin(client, adCredentials, null, async () => null)).ok, false);
        await assert.rejects(() => attemptLogin(client, adCredentials, null, async () => {
            throw new InputError("AD service unavailable", 503);
        }), (error: unknown) => error instanceof InputError && error.status === 503);
        assert.equal((await client.query("SELECT failed_attempts FROM public.m_tanto WHERE tanto_code = $1", [adLogin.user.tanto_code])).rows[0].failed_attempts, 1);
        const adRow = await getStaff(adLogin.user.tanto_code, client);
        await assert.rejects(() => resetStaffPassword(client, adRow.tanto_code, secret(), adRow.version, admin), InputError);
        await assert.rejects(() => attemptPasswordChange(client, adAgain.token, adPassword, secret()), InputError);
        await assert.rejects(() => saveStaff(client, profile(adRow, { logon_id: `other_${suffix}` }), admin, false), InputError);
        if (baseline.staff === "0") {
            const adAdministrator = await saveStaff(client, profile(adRow, { role: "admin" }), admin, false);
            await assert.rejects(() => saveStaff(client, profile(admin, { del_flg: "1" }), admin, false),
                (error: unknown) => error instanceof InputError && error.status === 409);
            await saveStaff(client, profile(adAdministrator, { role: "editor" }), admin, false);
        }
        await saveStaff(client, profile(await getStaff(adRow.tanto_code, client), { del_flg: "1" }), admin, false);
        assert.equal((await attemptLogin(client, adCredentials, null, neverAd)).ok, false);
        assert.equal(await getSessionUser(adLogin.token, client), null);
        assert.equal((await client.query("SELECT COUNT(*)::integer AS count FROM public.m_tanto WHERE logon_id = $1", [adIdentity.logonId])).rows[0].count, 1);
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
        `, [[admin.tanto_code, editor.tanto_code, viewer.tanto_code, adRow.tanto_code]])).rows;
        const serialized = JSON.stringify(audit);
        assert.ok(!serialized.includes("$scrypt$") && ![adminPassword, editorPassword, viewerPassword, editorNew, resetPassword, adPassword]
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
