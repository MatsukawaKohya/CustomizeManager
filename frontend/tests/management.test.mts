import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
    BODY_FIELDS, createSearchCsv, fieldEditable, HEADER_FIELDS, INITIAL_SEARCH, InputError,
    masterType, normalizeSearch, parseCorporationInput, parseMasterInput, parseRecordPatch, parseSearch, parseSearchInput, validateWriteOrigin,
    type FieldValues, type MasterRow, type ProductCode, type RecordDetail, type SearchRow
} from "../app/lib/customizations.ts";
import {
    createCorporation, exportRecords, getDatabasePool, getHistory, getMasters, getMetadata, getRecord,
    saveMaster, searchOrder, searchRecords, searchWhere, updateRecord
} from "../app/lib/customizations-db.server.ts";
import { ApiError, requestCsv } from "../app/lib/client-api.ts";
import type { SessionUser } from "../app/lib/staff.ts";

const TEST_ACTOR: SessionUser = {
    tanto_code: "TEST_ACTOR", logon_id: "test-actor", tanto_name: "Validation actor",
    role: "admin", auth_provider: "local", password_change_required: false
};

function masterRow(type: string, code: string, name: string, flag: string | null = null): MasterRow {
    return { kbn_type_code: type, kbn_code: code, kbn_type_name: type, kbn_name: name, disp_order: code,
        del_flg: "0", func_code1: flag, func_code2: null, func_code3: null, func_code4: null, func_code5: null,
        version: "1", updated_at: null };
}
const INITIAL_EDITABLE = new Set([
    ...Array.from({ length: 27 }, (_, index) => String(index + 4).padStart(3, "0")),
    "032", "033", "034", "035", "036", "048", "053", "054", "055", "057", "064", "065",
    "066", "067", "068", "069", "070"
]);
const TEST_MASTERS = [...Object.values(HEADER_FIELDS), ...Object.values(BODY_FIELDS)].map((field) => {
    assert.ok(field.editCode);
    return masterRow("019", field.editCode, field.label, INITIAL_EDITABLE.has(field.editCode) ? "1" : "0");
});
const parsePatch = (value: unknown, masters = TEST_MASTERS) => parseRecordPatch(value, masters);

function patch() {
    return {
        product: "001", identifier: "MR", bodyId: "1",
        headerVersion: "123", bodyVersion: "123", header: {}, body: {}
    };
}

test("imported fields, identity fields and a spoofed audit user are rejected, not silently ignored", () => {
    for (const field of ["houzin_id", "houzin_name", "customize_list_path", "upd_user"]) {
        assert.throws(() => parsePatch({ ...patch(), header: { [field]: "changed" } }), InputError);
    }
    for (const field of ["fiscal_year", "customize_no", "program_name", "fse_person", "basic_design_path", "development_man_days", "status"]) {
        assert.throws(() => parsePatch({ ...patch(), body: { [field]: "changed" } }), InputError);
    }
    assert.throws(() => parsePatch({ ...patch(), actor: "administrator" }), InputError);
    assert.throws(() => parsePatch({ ...patch(), bodyId: null, body: { remarks: "orphan" } }), InputError);
});

test("FSE updates validate exact database limits while preserving NULL, zero and multiline values", () => {
    const parsed = parsePatch({
        ...patch(), header: { start_nendo: null, search_memo1: "A\nB" },
        body: { fse_man_days: "0", instruction_ticket_no: "#123", remarks: "" }
    });
    assert.equal(parsed.body.fse_man_days, "0.00");
    assert.equal(parsed.body.remarks, null);
    assert.equal(parsed.header.search_memo1, "A\nB");
    assert.equal(parsePatch({ ...patch(), body: { fse_man_days: "99999999.99" } }).body.fse_man_days, "99999999.99");
    for (const value of ["-1", "1.001", "100000000", "NaN", "1e2"]) {
        assert.throws(() => parsePatch({ ...patch(), body: { fse_man_days: value } }), InputError);
    }
    assert.throws(() => parsePatch({ ...patch(), header: { start_nendo: "24" } }), InputError);
    assert.throws(() => parsePatch({ ...patch(), body: { use_kbn: null } }), InputError);
    assert.throws(() => parsePatch({ ...patch(), header: { search_memo1: "a".repeat(1001) } }), InputError);
    assert.equal(parsePatch({ ...patch(), header: { search_memo1: "a".repeat(1000) } }).header.search_memo1?.length, 1000);
});

test("database editing flags can enable imported fields, revoke FSE editing, and cannot unlock identity or audit fields", () => {
    const changed = TEST_MASTERS.map((row) => ({ ...row, func_code1:
        ["050", "047", "001", "039"].includes(row.kbn_code) ? "1" : row.kbn_code === "065" ? "0" : row.func_code1 }));
    const parsed = parsePatch({ ...patch(), body: { function_content: "a".repeat(5000), instruction_date: "2024-02-29" } }, changed);
    assert.equal(parsed.body.function_content?.length, 5000);
    assert.throws(() => parsePatch({ ...patch(), body: { function_content: "a".repeat(5001) } }, changed), InputError);
    assert.throws(() => parsePatch({ ...patch(), body: { instruction_date: "2023-02-29" } }, changed), InputError);
    assert.throws(() => parsePatch({ ...patch(), body: { remarks: "changed" } }, changed), /編集可否設定/);
    assert.throws(() => parsePatch({ ...patch(), header: { product_kbn: "002" } }, changed), InputError);
    assert.throws(() => parsePatch({ ...patch(), header: { upd_date: "2026-12-14" } }, changed), InputError);
    assert.equal(parsePatch({ ...patch(), body: { remarks: "a".repeat(5000) } }).body.remarks?.length, 5000);
    assert.throws(() => parsePatch({ ...patch(), body: { remarks: "a".repeat(5001) } }), InputError);
});

test("header creation requires identity and name, rejects detail/audit payloads and does not reuse edit permissions for initial identity", () => {
    const input = { product: "002", identifier: "NEW", name: "New corporation", header: {} };
    assert.doesNotThrow(() => parseCorporationInput(input, TEST_MASTERS));
    for (const change of [{ name: " " }, { product: "2" }, { body: { program_name: "not a header" } },
        { header: { houzin_name: "nested identity" } }, { header: { ins_user: "spoofed" } }]) {
        assert.throws(() => parseCorporationInput({ ...input, ...change }, TEST_MASTERS), InputError);
    }
});

test("searches bind values, combine conditions with AND and distinguish overlapping corporation IDs by product", () => {
    const attack = "' OR 1=1 -- %_";
    const where = searchWhere({
        ...INITIAL_SEARCH, product: "002", corporationProduct: "002", identifier: "ME",
        filters: [{ field: "body.function_content", value: attack }, { field: "head.search_memo1", value: "ＡＢＣ" }]
    });
    assert.ok(!where.clause.includes(attack));
    assert.ok(where.clause.includes("h.product_kbn = $1 AND h.product_kbn = $2 AND h.houzin_id = $3"));
    assert.deepEqual(where.values, ["002", "002", "ME", attack.toLowerCase(), "abc"]);
    assert.throws(() => parseSearch(new URLSearchParams({ identifier: "ME" })), InputError);
    assert.throws(() => parseSearch(new URLSearchParams({ filters: JSON.stringify([{ field: "body.foo;DROP TABLE x", value: "x" }]) })), InputError);
    assert.throws(() => parseSearch(new URLSearchParams({ filters: JSON.stringify([{ field: "body.shipment_date", value: "2023-02-29" }]) })), InputError);
    assert.throws(() => parseSearch(new URLSearchParams({ pageSize: "100000" })), InputError);
    assert.equal(parseSearch(new URLSearchParams({ filters: JSON.stringify([{ field: "body.fse_man_days", value: "1.5" }]) })).conditions.filters[0].value, "1.50");
});

test("range, exact, multiple-office and product-specific version searches bind typed values and reject incompatible operators", () => {
    const parsed = parseSearch(new URLSearchParams({ filters: JSON.stringify([
        { field: "head.start_nendo", value: "2020", operator: "gte" },
        { field: "body.fse_man_days", value: "1.5", operator: "lte" },
        { field: "head.tanto_kyoten_kbn", value: "", values: ["003", "007", "003"], operator: "eq" },
        { field: "body.ins_date", value: "2026-12-01", operator: "gte" },
        { field: "body.program_name", value: "ＡＢＣ", operator: "eq" }
    ]), sort: "fiscal_year", direction: "desc" }));
    const where = searchWhere(parsed.conditions);
    assert.deepEqual(where.values, ["2020", "1.50", "003", "007", "2026-12-01", "abc"]);
    assert.match(where.clause, />= \$1::integer/);
    assert.match(where.clause, /<= \$2::numeric/);
    assert.match(where.clause, /IN \(\$3, \$4\)/);
    assert.match(where.clause, /"ins_date"::date >= \$5::date/);
    assert.match(searchOrder(parsed.conditions), /fiscal_year"::integer DESC NULLS LAST/);
    const versions = parseSearch(new URLSearchParams({ filters: JSON.stringify([{ field: "head.start_version_kbn", value: "002:003" }]) }));
    assert.deepEqual(searchWhere(versions.conditions).values, ["002", "003"]);
    for (const filter of [
        { field: "head.houzin_type_kbn", value: "001", operator: "gte" },
        { field: "body.program_name", value: "ABC", operator: "lte" },
        { field: "body.ins_date", value: "2026-02-30", operator: "eq" },
        { field: "head.start_version_kbn", value: "003" },
        { field: "body.status", value: "", values: ["001"] }
    ]) assert.throws(() => parseSearch(new URLSearchParams({ filters: JSON.stringify([filter]) })), InputError);
    assert.throws(() => parseSearch(new URLSearchParams({ product: "001",
        filters: JSON.stringify([{ field: "head.current_version_kbn", value: "002:003" }]) })), InputError);
    assert.throws(() => parseSearch(new URLSearchParams({ sort: "status; DROP TABLE x" })), InputError);
});

test("fixed master codes and malformed master state/order are rejected before reaching the database", () => {
    const input = { typeCode: "009", code: "009", name: "test", displayOrder: "1", state: "0", version: null,
        functionCodes: [null, null, null, null, null] };
    assert.throws(() => parseMasterInput(input, true), InputError);
    assert.throws(() => parseMasterInput({ ...input, typeCode: "003", displayOrder: "1.5" }, true), InputError);
    assert.throws(() => parseMasterInput({ ...input, typeCode: "003", state: "2" }, true), InputError);
    assert.throws(() => parseMasterInput({ ...input, typeCode: "003", originalCode: "001" }, false), InputError);
    assert.throws(() => parseMasterInput({ ...input, typeCode: "019", code: "001", version: "1",
        functionCodes: ["1", null, null, null, null] }, false), /主キー/);
    assert.throws(() => parseMasterInput({ ...input, typeCode: "019", code: "032", version: "1",
        functionCodes: ["2", null, null, null, null] }, false), InputError);
    assert.throws(() => parseMasterInput({ ...input, typeCode: "003", functionCodes: [null, null, null, null] }, true), InputError);
});

test("JSON search carries twenty maximum-length conditions without putting them into an IIS-limited URL", () => {
    const filters = Array.from({ length: 20 }, () => ({ field: "body.function_content", value: "a".repeat(1000), operator: "contains" }));
    const parsed = parseSearchInput({ filters, page: 1, pageSize: 50, sort: "houzin_name", direction: "asc", export: "csv" });
    assert.equal(parsed.conditions.filters.length, 20);
    assert.equal(parsed.conditions.filters[19].value.length, 1000);
    assert.equal(parsed.exportCsv, true);
    for (const input of [{ filters: [...filters, filters[0]] }, { filters: null }, { identifier: {} },
        { page: {} }, { export: "xlsx" }, { filters, actor: "administrator" }]) {
        assert.throws(() => parseSearchInput(input), InputError);
    }
});

test("CSV matches displayed master names, preserves quotes/newlines and neutralizes spreadsheet formulas", () => {
    const row: SearchRow = { product_kbn: "001", houzin_id: "CSV", houzin_name: "CSV corporation",
        houzin_type_kbn: null, body_id: "1", fiscal_year: "2026", customize_no: "67-2", project_code: null,
        gyoumu: "001", function_content: 'a,"b"\nline', program_name: " =1+1", function_type: null, status: "FSE" };
    const csv = createSearchCsv([row], [masterRow("001", "001", "国公立版"), masterRow("017", "001", "発生源")]);
    assert.equal(csv.charCodeAt(0), 0xfeff);
    assert.equal(csv.split("\r\n")[0].split(",").length, 12);
    assert.ok(csv.includes('"国公立版"') && csv.includes('"発生源"'));
    assert.ok(csv.includes('"a,""b""\nline"') && csv.includes('"\' =1+1"'));
    assert.ok(csv.includes('"FSE（未対応の既存値）"'));
});

test("CSV requests do not download JSON failures or success-shaped non-CSV responses", async (context) => {
    let response = new Response(JSON.stringify({ error: "Not allowed", code: "FORBIDDEN" }), {
        status: 403, headers: { "Content-Type": "application/json" }
    });
    context.mock.method(globalThis, "fetch", async () => response.clone());
    await assert.rejects(() => requestCsv("/api/corporations/search"),
        (error: unknown) => error instanceof ApiError && error.status === 403 && error.code === "FORBIDDEN");
    response = new Response("{}", { headers: { "Content-Type": "application/json" } });
    await assert.rejects(() => requestCsv("/api/corporations/search"), /CSV応答/);
    response = new Response("\uFEFFa,b\r\n1,2\r\n", { headers: { "Content-Type": "text/csv; charset=utf-8" } });
    const blob = await requestCsv("/api/corporations/search");
    assert.deepEqual([...new Uint8Array(await blob.arrayBuffer()).slice(0, 3)], [239, 187, 191]);
});

test("same-origin checks use actual Host, not NextRequest's normalized loopback hostname", () => {
    assert.doesNotThrow(() => validateWriteOrigin("http://127.0.0.1:3000", "127.0.0.1:3000", "http:", "same-origin"));
    assert.doesNotThrow(() => validateWriteOrigin("http://localhost:3000", "localhost:3000", "http:", "same-origin"));
    for (const origin of ["http://localhost:3000", "https://127.0.0.1:3000", "http://unrelated.invalid", "null"]) {
        assert.throws(() => validateWriteOrigin(origin, "127.0.0.1:3000", "http:", "same-origin"), InputError);
    }
    assert.throws(() => validateWriteOrigin("http://127.0.0.1:3000", "127.0.0.1:3000", "http:", "cross-site"), InputError);
});

test("real DB updates and history are atomic, preserve imported fields, reject stale writes and roll back completely", {
    skip: process.env.CUSTOMIZE_MANAGER_DB_TESTS !== "1"
}, async () => {
    const pool = getDatabasePool();
    const client = await pool.connect();
    let before: RecordDetail | undefined;
    let historyCount = "";
    let masterCount = "";
    try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5s'");
        const first = (await client.query<{ product_kbn: ProductCode; houzin_id: string; body_id: string }>(`
            SELECT product_kbn, houzin_id, body_id::text FROM public.wg_houzin_cust_body
            WHERE del_flg = 0 ORDER BY body_id LIMIT 1
        `)).rows[0];
        assert.ok(first);
        const key = { product: first.product_kbn, identifier: first.houzin_id, bodyId: first.body_id };
        before = await getRecord(key, client);
        const masters = await getMasters(client);
        historyCount = (await client.query("SELECT COUNT(*)::text AS count FROM public.wg_cust_change_history")).rows[0].count;
        masterCount = (await client.query("SELECT COUNT(*)::text AS count FROM public.m_kbn")).rows[0].count;
        const parsed = parseRecordPatch({
            ...key, headerVersion: before.headerVersion, bodyVersion: before.bodyVersion,
            header: { search_memo1: "__screen_transaction_test__" },
            body: { search_memo1: "__body_transaction_test__", fse_man_days: "1.25" }
        }, masters);
        const updated = await updateRecord(client, parsed, TEST_ACTOR);
        assert.equal(updated.changes, 3);
        assert.equal(updated.record.header.search_memo1, "__screen_transaction_test__");
        assert.equal(updated.record.body?.fse_man_days, "1.25");
        assert.equal(updated.record.body?.upd_user, TEST_ACTOR.tanto_code);
        for (const [field, definition] of Object.entries(HEADER_FIELDS)) {
            if (!fieldEditable(definition, masters) && !["upd_date", "upd_user"].includes(field)) {
                assert.equal(updated.record.header[field], before.header[field], `header ${field}`);
            }
        }
        for (const [field, definition] of Object.entries(BODY_FIELDS)) {
            if (!fieldEditable(definition, masters) && !["upd_date", "upd_user"].includes(field)) {
                assert.equal(updated.record.body?.[field], before.body?.[field], `body ${field}`);
            }
        }
        const history = await client.query("SELECT old_value, new_value, changed_by FROM public.wg_cust_change_history WHERE history_id > 0 ORDER BY history_id DESC LIMIT 3");
        assert.equal(history.rows.length, 3);
        assert.ok(history.rows.every((row) => row.changed_by === TEST_ACTOR.tanto_code));
        const visibleHistory = await getHistory(key, client);
        assert.equal(visibleHistory.length, 3);
        assert.ok(visibleHistory.every((row) => row.changed_at.includes("T") && Number.isFinite(Date.parse(row.changed_at))));
        await assert.rejects(() => updateRecord(client, parsed, TEST_ACTOR), (error: unknown) => error instanceof InputError && error.status === 409);
        const noOp = await updateRecord(client, {
            ...parsed, headerVersion: updated.record.headerVersion, bodyVersion: updated.record.bodyVersion
        }, TEST_ACTOR);
        assert.equal(noOp.changes, 0);
        const productMaster = masters.find((row) => row.kbn_type_code === "001" && row.kbn_code === first.product_kbn);
        assert.ok(productMaster);
        await assert.rejects(() => saveMaster(client, {
            typeCode: "001", code: first.product_kbn, name: productMaster.kbn_name,
            displayOrder: productMaster.disp_order, state: "1", version: productMaster.version,
            functionCodes: [null, null, null, null, null]
        }, false, TEST_ACTOR), (error: unknown) => error instanceof InputError && error.status === 409);
        const suffix = Date.now().toString(36);
        const occupied = new Set(masters.filter((row) => row.kbn_type_code === "003").map((row) => row.kbn_code));
        const code = Array.from({ length: 1000 }, (_, index) => String(999 - index).padStart(3, "0")).find((entry) => !occupied.has(entry));
        assert.ok(code);
        const input = parseMasterInput({
            typeCode: "003", code, name: `Rollback test ${suffix}`,
            displayOrder: "99999", state: "0", version: null, functionCodes: ["ONE", null, "THREE", null, "FIVE"]
        }, true);
        const saved = await saveMaster(client, input, true, TEST_ACTOR);
        assert.ok(saved.some((row) => row.kbn_type_code === input.typeCode && row.kbn_code === input.code && row.kbn_name === input.name));
        const master = saved.find((row) => row.kbn_type_code === input.typeCode && row.kbn_code === input.code);
        assert.ok(master?.updated_at && Number.isFinite(Date.parse(master.updated_at)));
        assert.equal(master.func_code5, "FIVE");
        await client.query("ROLLBACK");
        assert.deepEqual(await getRecord(key, client), before);
        assert.equal((await client.query("SELECT COUNT(*)::text AS count FROM public.wg_cust_change_history")).rows[0].count, historyCount);
        assert.equal((await client.query("SELECT COUNT(*)::text AS count FROM public.m_kbn")).rows[0].count, masterCount);
    } finally {
        await client.query("ROLLBACK");
        client.release();
        await pool.end();
    }
});

test("basic-design migration preserves every original record, legacy classification and five functional codes, and rolls back", {
    skip: process.env.CUSTOMIZE_MANAGER_MIGRATION_TESTS !== "1"
}, async () => {
    const pool = getDatabasePool();
    const client = await pool.connect();
    const bodyQuery = `SELECT body_id::text, product_kbn, gyoumu, function_type, status, diversion_kbn, use_kbn, ins_date::text, fse_man_days::text
        FROM public.wg_houzin_cust_body ORDER BY body_id`;
    const headQuery = `SELECT (SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each_text(to_jsonb(h)) e) AS data
        FROM public.wg_houzin_cust_head h ORDER BY product_kbn, houzin_id`;
    const masterQuery = `SELECT kbn_type_code, kbn_code, kbn_name FROM public.m_kbn ORDER BY kbn_type_code, kbn_code`;
    try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5s'");
        const oldMasters = (await client.query<{ kbn_type_code: string; kbn_code: string; kbn_name: string }>(masterQuery)).rows;
        const oldHeads = (await client.query<{ data: FieldValues }>(headQuery)).rows;
        const oldBodies = (await client.query<FieldValues>(bodyQuery)).rows;
        await client.query(readFileSync(resolve(import.meta.dirname, "..", "..", "database",
            "20261214_align_basic_design_categories.sql"), "utf8"));
        const metadata = await getMetadata(client);
        assert.equal(metadata.masters.length, 168);
        assert.equal(new Set(metadata.masters.map((row) => row.kbn_type_code)).size, 19);
        assert.equal(metadata.masters.filter((row) => row.kbn_type_code === "019").length, 74);
        assert.equal(metadata.masters.filter((row) => row.kbn_type_code === "019" && row.func_code1 === "1").length, 44);
        const heads = (await client.query<{ data: FieldValues }>(headQuery)).rows;
        const headIndex = new Map(heads.map(({ data }) => [`${data.product_kbn}:${data.houzin_id}`, data]));
        const oldTypes: Record<string, string> = {
            houzin_type_kbn: "0001", tanto_kyoten_kbn: "0003", start_version_kbn: "0013", current_version_kbn: "0013",
            latest_replace_type_kbn: "0004", server_os_version_kbn: "0006", hassei_installed_kbn: "0014",
            hassei_auth_method_kbn: "0009", hassei_mail_method_kbn: "0010", hassei_domain_kbn: "0014",
            cs_auth_method_kbn: "0009", cs_mail_method_kbn: "0010", rdgateway_installed_kbn: "0014",
            mynumber_installed_kbn: "0014", library_op_installed_kbn: "0014", travel_op_installed_kbn: "0014",
            ekispert_installed_kbn: "0014", reward_op_installed_kbn: "0014", denshi_kessai_op_kbn: "0005",
            denchouhou_op_kbn: "0014", invoice_op_kbn: "0014", amazon_op_kbn: "0014"
        };
        function classified(value: string | null, type: string, status = false, fallback = value) {
            if (value === null) return null;
            const name = normalizeSearch(value).replace(status ? /^(?:[0-9]+|xx)\s*:\s*/i : /^$/, "");
            return metadata.masters.find((row) => row.kbn_type_code === type && normalizeSearch(row.kbn_name) === name)?.kbn_code ?? fallback;
        }
        for (const { data: old } of oldHeads) {
            const product = old.product_kbn === "1" ? "001" : "002";
            const current = headIndex.get(`${product}:${old.houzin_id}`);
            assert.ok(current);
            for (const [field, definition] of Object.entries(HEADER_FIELDS)) {
                const type = masterType(definition, product);
                if (!type) continue;
                let name = oldMasters.find((row) => row.kbn_type_code === oldTypes[field] && row.kbn_code === old[field])?.kbn_name ?? old[field];
                if (field === "product_kbn") name = product === "001" ? "国公立版" : "私学版";
                if (field === "tanto_kyoten_kbn" && ["01", "02", "03"].includes(old[field] ?? "")) name = "本社";
                assert.equal(current[field], classified(name, type, false, old[field]), `header ${product}:${old.houzin_id} ${field}`);
            }
        }
        const bodies = (await client.query<FieldValues>(bodyQuery)).rows;
        const bodyIndex = new Map(oldBodies.map((row) => [row.body_id, row]));
        assert.equal(bodies.length, oldBodies.length);
        for (const row of bodies) {
            const old = bodyIndex.get(row.body_id);
            assert.ok(old);
            assert.equal(row.product_kbn, old.product_kbn === "1" ? "001" : "002");
            assert.equal(row.gyoumu, classified(old.gyoumu, "017"), `body ${row.body_id} business`);
            assert.equal(row.function_type, classified(old.function_type, "016"), `body ${row.body_id} function`);
            assert.equal(row.status, classified(old.status, "018", true), `body ${row.body_id} status`);
            assert.equal(row.diversion_kbn, old.diversion_kbn === "1" ? "001" : "002");
            assert.equal(row.use_kbn, old.use_kbn === "1" ? "001" : "002");
        }
        assert.ok(metadata.legacyChoices["body.function_type"].some((row) => row.value === "照会"));
        const first = (await client.query<{ product_kbn: ProductCode; houzin_id: string; body_id: string }>(`
            SELECT product_kbn, houzin_id, body_id::text FROM public.wg_houzin_cust_body WHERE del_flg = 0 ORDER BY body_id LIMIT 1
        `)).rows[0];
        assert.ok(first);
        const key = { product: first.product_kbn, identifier: first.houzin_id, bodyId: first.body_id };
        const record = await getRecord(key, client);
        await assert.rejects(() => updateRecord(client, { ...key, headerVersion: record.headerVersion,
            bodyVersion: record.bodyVersion, header: {}, body: { program_name: "not allowed" } }, TEST_ACTOR), /編集可否設定/);
        await client.query("UPDATE public.wg_houzin_cust_body SET ins_date = $2::timestamp WHERE body_id = $1",
            [first.body_id, "2040-01-02 23:59:59.123456"]);
        for (const operator of ["eq", "gte"] as const) {
            const dated = await searchRecords({ ...INITIAL_SEARCH,
                filters: [{ field: "body.ins_date", value: "2040-01-02", operator }] }, 1, 50, client);
            assert.equal(dated.total, 1);
        }
        const throughDate = await searchRecords({ ...INITIAL_SEARCH,
            filters: [{ field: "body.ins_date", value: "2040-01-02", operator: "lte" }] }, 1, 50, client);
        assert.equal(throughDate.total, metadata.bodyCount);
        const amount = record.body?.fse_man_days === "1.25" ? "2.50" : "1.25";
        const bodyOnly = await updateRecord(client, { ...key, headerVersion: "0",
            bodyVersion: record.bodyVersion, header: {}, body: { fse_man_days: amount } }, TEST_ACTOR);
        assert.equal(bodyOnly.record.headerVersion, record.headerVersion);
        assert.equal(bodyOnly.record.body?.fse_man_days, amount);

        const flag = metadata.masters.find((row) => row.kbn_type_code === "019" && row.kbn_code === "037");
        assert.ok(flag);
        const saved = await saveMaster(client, { typeCode: "019", code: flag.kbn_code, name: flag.kbn_name,
            displayOrder: flag.disp_order, state: "0", version: flag.version,
            functionCodes: ["0", "TWO", "THREE", "FOUR", "FIVE"] }, false, TEST_ACTOR);
        assert.equal(saved.find((row) => row.kbn_type_code === "019" && row.kbn_code === "037")?.func_code5, "FIVE");
        await assert.rejects(() => saveMaster(client, { typeCode: "019", code: flag.kbn_code, name: flag.kbn_name,
            displayOrder: flag.disp_order, state: "0", version: flag.version,
            functionCodes: ["1", null, null, null, null] }, false, TEST_ACTOR), /主キー/);
        const privateVersion = metadata.masters.find((row) => row.kbn_type_code === "005" && row.kbn_code === "003");
        assert.ok(privateVersion);
        await assert.rejects(() => saveMaster(client, { typeCode: "005", code: privateVersion.kbn_code, name: privateVersion.kbn_name,
            displayOrder: privateVersion.disp_order, state: "1", version: privateVersion.version,
            functionCodes: [null, null, null, null, null] }, false, TEST_ACTOR),
        (error: unknown) => error instanceof InputError && error.status === 409);

        const input = parseCorporationInput({ product: "001", identifier: `T_${Date.now().toString(36)}`,
            name: "Header creation validation", header: { search_memo1: "New header only" } }, metadata.masters);
        const created = await createCorporation(client, input, TEST_ACTOR);
        assert.equal(created.body, null);
        assert.equal(created.header.ins_user, TEST_ACTOR.tanto_code);
        assert.equal(created.header.search_memo1, "New header only");
        await assert.rejects(() => createCorporation(client, input, TEST_ACTOR),
            (error: unknown) => error instanceof InputError && error.status === 409);
        await createCorporation(client, { ...input, product: "002" }, { ...TEST_ACTOR, role: "editor" });
        await assert.rejects(() => createCorporation(client, { ...input, identifier: "VIEWER_NOT_ALLOWED" }, { ...TEST_ACTOR, role: "viewer" }),
            (error: unknown) => error instanceof InputError && error.status === 403);
        const result = await searchRecords({ ...INITIAL_SEARCH, corporationProduct: "001", identifier: input.identifier }, 1, 50, client);
        assert.equal(result.total, 1);
        assert.equal(result.rows[0].body_id, null);
        const conditions = { ...INITIAL_SEARCH, sort: "fiscal_year" as const, direction: "asc" as const };
        const page = await searchRecords(conditions, 1, 50, client);
        const exported = await exportRecords(conditions, client);
        assert.equal(exported.length, page.total);
        assert.ok(exported.length > page.rows.length);
        assert.deepEqual(exported.slice(0, 50), page.rows);

        await client.query("ROLLBACK");
        assert.deepEqual((await client.query(masterQuery)).rows, oldMasters);
        assert.deepEqual((await client.query(headQuery)).rows, oldHeads);
        assert.deepEqual((await client.query(bodyQuery)).rows, oldBodies);
        assert.equal((await client.query(`SELECT COUNT(*)::integer AS count FROM information_schema.columns
            WHERE table_schema = 'public' AND table_name = 'm_kbn' AND column_name LIKE 'func_code%'`)).rows[0].count, 0);
    } finally {
        await client.query("ROLLBACK");
        client.release();
        await pool.end();
    }
});
