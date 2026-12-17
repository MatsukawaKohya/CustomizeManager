import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { getDatabasePool } from "../app/lib/customizations-db.server.ts";
import { hashPassword } from "../app/lib/password.server.ts";
import type { SessionUser, StaffRow } from "../app/lib/staff.ts";

interface AuthResponse { user?: SessionUser; error?: string; code?: string }

test("HTTP authentication protects every data API and enforces cookies, password change and role/session invalidation", {
    skip: !process.env.CUSTOMIZE_MANAGER_TEST_URL
}, async () => {
    const base = new URL(process.env.CUSTOMIZE_MANAGER_TEST_URL!);
    if (!["localhost", "127.0.0.1", "[::1]"].includes(base.hostname) || base.protocol !== "http:") {
        throw new Error("HTTP authentication tests only run against a local development server");
    }
    const pool = getDatabasePool();
    const suffix = randomBytes(3).toString("hex");
    const adminCode = `HA${suffix}`;
    const editorCode = `HE${suffix}`;
    const viewerCode = `HV${suffix}`;
    const codes = [adminCode, editorCode, viewerCode];
    const autoLogonIds = [`auto_first_${suffix}`, `auto_second_${suffix}`];
    const password = `HTTP-test-${randomBytes(18).toString("base64url")}`;
    const initialPassword = randomBytes(4).toString("base64url").slice(0, 5);
    const changedPassword = `!${randomBytes(3).toString("base64url")}`;
    const before = (await pool.query(`
        SELECT (SELECT COUNT(*) FROM public.m_tanto)::text AS staff,
            (SELECT COUNT(*) FROM public.wg_auth_session)::text AS sessions,
            (SELECT COUNT(*) FROM public.wg_cust_change_history)::text AS history
    `)).rows[0];
    async function call<T>(path: string, method = "GET", body?: unknown, cookie?: string, origin = base.origin) {
        const response = await fetch(new URL(path, base), {
            method,
            headers: { ...(body !== undefined ? { "Content-Type": "application/json", Origin: origin } : {}), ...(cookie ? { Cookie: cookie } : {}) },
            ...(body !== undefined ? { body: JSON.stringify(body) } : {})
        });
        const data = await response.json() as T;
        return { status: response.status, data, cookie: response.headers.get("set-cookie") };
    }
    const login = (id: string, loginPassword = password) => call<AuthResponse>("/api/auth/login", "POST", { logonId: id, password: loginPassword });
    const cookieValue = (value: string | null) => {
        assert.ok(value);
        assert.ok(/HttpOnly/i.test(value) && /SameSite=Lax/i.test(value) && /Max-Age=28800/i.test(value));
        assert.ok(!/;\s*Secure(?:;|$)/i.test(value), "explicit HTTP mode must use a Cookie that can be sent over HTTP");
        return value.split(";")[0];
    };
    const staffBody = (code: string, role: "editor" | "viewer") => ({
        tanto_code: code, logon_id: code.toLowerCase(), tanto_name: `HTTP ${role}`,
        valid_from: new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" }),
        valid_until: null, role, del_flg: "0", password: initialPassword, passwordConfirm: initialPassword
    });
    try {
        const anonymousSession = await call<AuthResponse>("/api/auth/session");
        assert.equal(anonymousSession.status, 200);
        assert.equal(anonymousSession.data.user, null);
        for (const path of ["/api/metadata", "/api/corporations", "/api/history?product=001&identifier=MR&bodyId=1", "/api/masters", "/api/staff"]) {
            assert.equal((await call(path)).status, 401);
        }
        const microsoft = await fetch(new URL("/api/auth/microsoft", base));
        assert.equal(microsoft.status, 404);
        assert.equal(microsoft.headers.get("set-cookie"), null);
        const hash = await hashPassword(password);
        await pool.query(`
            INSERT INTO public.m_tanto (tanto_code, logon_id, tanto_name, role, password_hash, password_change_required, ins_user)
            VALUES ($1, $2, 'HTTP validation administrator', 'admin', $3, false, $1)
        `, [adminCode, adminCode.toLowerCase(), hash]);
        const foreignOrigin = await call<AuthResponse>("/api/auth/login", "POST",
            { logonId: adminCode, password }, undefined, "http://unrelated.invalid");
        assert.equal(foreignOrigin.status, 403);
        assert.equal((await call("/api/auth/login", "POST", { logonId: adminCode, password, role: "admin" })).status, 400);
        const adminLogin = await login(adminCode);
        assert.equal(adminLogin.status, 200);
        assert.equal(adminLogin.data.user?.role, "admin");
        assert.ok(adminLogin.data.user?.session_expires_at);
        const adminCookie = cookieValue(adminLogin.cookie);
        const resumed = await call<AuthResponse>("/api/auth/session", "GET", undefined, adminCookie);
        assert.equal(resumed.status, 200);
        assert.equal(resumed.data.user?.tanto_code, adminCode);
        assert.equal(resumed.data.user?.role, "admin");
        assert.equal((await call("/api/metadata", "GET", undefined, adminCookie)).status, 200);
        const detail = await call<{ record: {
            product: string; identifier: string; bodyId: string; headerVersion: string; bodyVersion: string;
        } }>("/api/corporations?detail=1&product=001&identifier=MR&bodyId=1", "GET", undefined, adminCookie);
        assert.equal(detail.status, 200);
        const record = detail.data.record;
        const patch = {
            product: record.product, identifier: record.identifier, bodyId: record.bodyId,
            headerVersion: record.headerVersion, bodyVersion: record.bodyVersion, header: {}, body: {}
        };
        assert.equal((await call("/api/corporations", "PATCH", { ...patch, body: { program_name: "not allowed" } }, adminCookie)).status, 400);
        const createdEditor = await call<{ staff: StaffRow }>("/api/staff", "POST", staffBody(editorCode, "editor"), adminCookie);
        const createdViewer = await call<{ staff: StaffRow }>("/api/staff", "POST", staffBody(viewerCode, "viewer"), adminCookie);
        assert.equal(createdEditor.status, 201);
        assert.equal(createdViewer.status, 201);
        assert.ok(!Object.hasOwn(createdEditor.data.staff, "password_hash") && !Object.hasOwn(createdEditor.data.staff, "auth_version"));
        const occupied = new Set((await pool.query<{ tanto_code: string }>(
            "SELECT tanto_code FROM public.m_tanto WHERE tanto_code ~ '^[0-9]{10}$'"
        )).rows.map((row) => row.tanto_code));
        let nextNumber = 0;
        const nextCode = () => {
            while (occupied.has(String(nextNumber).padStart(10, "0"))) nextNumber += 1;
            return String(nextNumber).padStart(10, "0");
        };
        const reservedCode = nextCode();
        const reserved = await call<{ staff: StaffRow }>("/api/staff", "POST", {
            ...staffBody(reservedCode, "viewer"), logon_id: `reserved_${suffix}`, del_flg: "1"
        }, adminCookie);
        assert.equal(reserved.status, 201);
        codes.push(reserved.data.staff.tanto_code);
        occupied.add(reservedCode);
        const expectedCodes = autoLogonIds.map(() => {
            const code = nextCode();
            occupied.add(code);
            return code;
        });
        const completed = await Promise.allSettled(autoLogonIds.map((logonId) => call<{ staff: StaffRow }>("/api/staff", "POST", {
            ...staffBody("", "viewer"), logon_id: logonId
        }, adminCookie)));
        const automatic = completed.map((result) => {
            if (result.status === "rejected") throw result.reason;
            return result.value;
        });
        assert.ok(automatic.every((result) => result.status === 201));
        const allocatedCodes = automatic.map((result) => result.data.staff.tanto_code);
        codes.push(...allocatedCodes);
        assert.deepEqual(allocatedCodes.sort(), expectedCodes.sort());
        assert.equal(new Set(allocatedCodes).size, 2);
        assert.ok(automatic.every((result) => result.data.staff.ins_user === adminCode));
        let editorCookie = "";
        let viewerCookie = "";
        for (const [code, role] of [[editorCode, "editor"], [viewerCode, "viewer"]] as const) {
            const initial = await login(code, initialPassword);
            assert.equal(initial.status, 200);
            assert.equal(initial.data.user?.password_change_required, true);
            const initialCookie = cookieValue(initial.cookie);
            const blocked = await call<AuthResponse>("/api/metadata", "GET", undefined, initialCookie);
            assert.equal(blocked.status, 403);
            assert.equal(blocked.data.code, "PASSWORD_CHANGE_REQUIRED");
            const changed = await call("/api/auth/password", "POST",
                { currentPassword: initialPassword, password: changedPassword, passwordConfirm: changedPassword }, initialCookie);
            assert.equal(changed.status, 200);
            assert.equal((await call("/api/metadata", "GET", undefined, initialCookie)).status, 401);
            const signedIn = await call<AuthResponse>("/api/auth/login", "POST", { logonId: code, password: changedPassword });
            assert.equal(signedIn.status, 200);
            assert.equal(signedIn.data.user?.password_change_required, false);
            const cookie = cookieValue(signedIn.cookie);
            if (role === "editor") editorCookie = cookie;
            else viewerCookie = cookie;
        }
        const editorSaved = await call<{ changes: number }>("/api/corporations", "PATCH", patch, editorCookie);
        assert.equal(editorSaved.status, 200);
        assert.equal(editorSaved.data.changes, 0);
        assert.equal((await call("/api/staff", "GET", undefined, adminCookie)).status, 200);
        assert.equal((await call("/api/staff", "GET", undefined, editorCookie)).status, 403);
        assert.equal((await call("/api/staff", "GET", undefined, viewerCookie)).status, 403);
        for (const cookie of [adminCookie, editorCookie, viewerCookie]) {
            assert.equal((await call("/api/corporations", "POST",
                { product: "001", identifier: "DISABLED", name: "Must not create", header: {} }, cookie)).status, 403);
        }
        assert.equal((await call("/api/masters", "GET", undefined, editorCookie)).status, 403);
        assert.equal((await call("/api/corporations", "PATCH", patch, viewerCookie)).status, 403);
        assert.equal((await call("/api/corporations", "GET", undefined, viewerCookie)).status, 200);
        for (let attempt = 0; attempt < 5; attempt += 1) {
            assert.equal((await call("/api/auth/login", "POST", { logonId: viewerCode, password })).status, 401);
        }
        const failures = (await pool.query<{ failed_attempts: number; locked: boolean }>(`
            SELECT failed_attempts, COALESCE(locked_until > CLOCK_TIMESTAMP(), false) AS locked
            FROM public.m_tanto WHERE tanto_code = $1
        `, [viewerCode])).rows[0];
        assert.equal(failures.failed_attempts, 5);
        assert.equal(failures.locked, true);
        assert.equal((await call("/api/auth/login", "POST", { logonId: viewerCode, password: changedPassword })).status, 401);
        const staff = (await call<{ staff: StaffRow[] }>("/api/staff", "GET", undefined, adminCookie)).data.staff;
        const editor = staff.find((row) => row.tanto_code === editorCode);
        const viewer = staff.find((row) => row.tanto_code === viewerCode);
        assert.ok(editor);
        assert.ok(viewer);
        assert.equal((await call("/api/staff/unlock", "POST", { tanto_code: viewerCode, version: viewer.version }, adminCookie)).status, 200);
        assert.equal((await call("/api/auth/login", "POST", { logonId: viewerCode, password: changedPassword })).status, 200);
        const deactivated = await call("/api/staff", "PATCH", {
            tanto_code: editor.tanto_code, logon_id: editor.logon_id, tanto_name: editor.tanto_name,
            tanto_name_kana: editor.tanto_name_kana, mail_address: editor.mail_address, contact: editor.contact, remarks: editor.remarks,
            valid_from: editor.valid_from, valid_until: editor.valid_until, role: editor.role, del_flg: "1", version: editor.version
        }, adminCookie);
        assert.equal(deactivated.status, 200);
        assert.equal((await call("/api/metadata", "GET", undefined, editorCookie)).status, 401);
        const loggedOut = await call("/api/auth/logout", "POST", {}, adminCookie);
        assert.equal(loggedOut.status, 200);
        assert.ok(/Max-Age=0/i.test(loggedOut.cookie ?? ""));
        assert.equal((await call("/api/metadata", "GET", undefined, adminCookie)).status, 401);
        assert.equal((await call<AuthResponse>("/api/auth/session", "GET", undefined, adminCookie)).data.user, null);
        const viewerToken = viewerCookie.slice(viewerCookie.indexOf("=") + 1);
        const { sessionHash } = await import("../app/lib/password.server.ts");
        await pool.query(`
            UPDATE public.wg_auth_session SET created_at = CLOCK_TIMESTAMP() - INTERVAL '1 hour',
                expires_at = CLOCK_TIMESTAMP() - INTERVAL '1 second' WHERE token_hash = $1
        `, [sessionHash(viewerToken)]);
        assert.equal((await call("/api/metadata", "GET", undefined, viewerCookie)).status, 401);
    } finally {
        const client = await pool.connect();
        try {
            await client.query("BEGIN");
            const allocated = await client.query<{ tanto_code: string }>(
                "SELECT tanto_code FROM public.m_tanto WHERE logon_id = ANY($1) AND ins_user = $2",
                [autoLogonIds, adminCode]
            );
            codes.push(...allocated.rows.map((row) => row.tanto_code));
            await client.query("DELETE FROM public.wg_auth_session WHERE tanto_code = ANY($1)", [codes]);
            await client.query("DELETE FROM public.wg_cust_change_history WHERE master_type_code = 'staff' AND entity_id = ANY($1)", [codes]);
            await client.query("DELETE FROM public.m_tanto WHERE tanto_code = ANY($1)", [codes]);
            await client.query("COMMIT");
            const after = (await client.query(`
                SELECT (SELECT COUNT(*) FROM public.m_tanto)::text AS staff,
                    (SELECT COUNT(*) FROM public.wg_auth_session)::text AS sessions,
                    (SELECT COUNT(*) FROM public.wg_cust_change_history)::text AS history
            `)).rows[0];
            assert.deepEqual(after, before);
        } catch (error: unknown) { await client.query("ROLLBACK"); throw error; }
        finally { client.release(); await pool.end(); }
    }
});
