import assert from "node:assert/strict";
import { test } from "node:test";
import {
    BODY_FIELDS, HEADER_FIELDS, INITIAL_SEARCH, InputError,
    parseMasterInput, parseRecordPatch, parseSearch, validateWriteOrigin,
    type RecordDetail
} from "../app/lib/customizations.ts";
import {
    getDatabasePool, getHistory, getRecord, saveMaster, searchWhere, updateRecord
} from "../app/lib/customizations-db.server.ts";
import type { SessionUser } from "../app/lib/staff.ts";

const TEST_ACTOR: SessionUser = {
    tanto_code: "TEST_ACTOR", logon_id: "test-actor", tanto_name: "Validation actor",
    role: "admin", password_change_required: false
};

function patch() {
    return {
        product: "1", identifier: "MR", bodyId: "1",
        headerVersion: "123", bodyVersion: "123", header: {}, body: {}
    };
}

test("imported fields, identity fields and a spoofed audit user are rejected, not silently ignored", () => {
    for (const field of ["houzin_id", "houzin_name", "customize_list_path", "upd_user"]) {
        assert.throws(() => parseRecordPatch({ ...patch(), header: { [field]: "changed" } }), InputError);
    }
    for (const field of ["fiscal_year", "customize_no", "program_name", "fse_person", "basic_design_path", "development_man_days", "status"]) {
        assert.throws(() => parseRecordPatch({ ...patch(), body: { [field]: "changed" } }), InputError);
    }
    assert.throws(() => parseRecordPatch({ ...patch(), actor: "administrator" }), InputError);
    assert.throws(() => parseRecordPatch({ ...patch(), bodyId: null, body: { remarks: "orphan" } }), InputError);
});

test("FSE updates validate exact database limits while preserving NULL, zero and multiline values", () => {
    const parsed = parseRecordPatch({
        ...patch(), header: { start_nendo: null, search_memo1: "A\nB" },
        body: { fse_man_days: "0", instruction_ticket_no: "#123", remarks: "" }
    });
    assert.equal(parsed.body.fse_man_days, "0.00");
    assert.equal(parsed.body.remarks, null);
    assert.equal(parsed.header.search_memo1, "A\nB");
    assert.equal(parseRecordPatch({ ...patch(), body: { fse_man_days: "99999999.99" } }).body.fse_man_days, "99999999.99");
    for (const value of ["-1", "1.001", "100000000", "NaN", "1e2"]) {
        assert.throws(() => parseRecordPatch({ ...patch(), body: { fse_man_days: value } }), InputError);
    }
    assert.throws(() => parseRecordPatch({ ...patch(), header: { start_nendo: "24" } }), InputError);
    assert.throws(() => parseRecordPatch({ ...patch(), body: { use_kbn: null } }), InputError);
    assert.throws(() => parseRecordPatch({ ...patch(), header: { search_memo1: "a".repeat(1001) } }), InputError);
    assert.equal(parseRecordPatch({ ...patch(), header: { search_memo1: "a".repeat(1000) } }).header.search_memo1?.length, 1000);
});

test("searches bind values, combine conditions with AND and distinguish overlapping corporation IDs by product", () => {
    const attack = "' OR 1=1 -- %_";
    const where = searchWhere({
        ...INITIAL_SEARCH, product: "2", corporationProduct: "2", identifier: "ME",
        filters: [{ field: "body.function_content", value: attack }, { field: "head.search_memo1", value: "ＡＢＣ" }]
    });
    assert.ok(!where.clause.includes(attack));
    assert.ok(where.clause.includes("h.product_kbn = $1 AND h.product_kbn = $2 AND h.houzin_id = $3"));
    assert.deepEqual(where.values, ["2", "2", "ME", attack.toLowerCase(), "abc"]);
    assert.throws(() => parseSearch(new URLSearchParams({ identifier: "ME" })), InputError);
    assert.throws(() => parseSearch(new URLSearchParams({ filters: JSON.stringify([{ field: "body.foo;DROP TABLE x", value: "x" }]) })), InputError);
    assert.throws(() => parseSearch(new URLSearchParams({ filters: JSON.stringify([{ field: "body.shipment_date", value: "2023-02-29" }]) })), InputError);
    assert.throws(() => parseSearch(new URLSearchParams({ pageSize: "100000" })), InputError);
    assert.equal(parseSearch(new URLSearchParams({ filters: JSON.stringify([{ field: "body.fse_man_days", value: "1.5" }]) })).conditions.filters[0].value, "1.50");
});

test("fixed master codes and malformed master state/order are rejected before reaching the database", () => {
    const input = { typeCode: "0014", code: "9", name: "test", displayOrder: "1", state: "0", version: null };
    assert.throws(() => parseMasterInput(input, true), InputError);
    assert.throws(() => parseMasterInput({ ...input, typeCode: "0003", displayOrder: "1.5" }, true), InputError);
    assert.throws(() => parseMasterInput({ ...input, typeCode: "0003", state: "2" }, true), InputError);
    assert.throws(() => parseMasterInput({ ...input, typeCode: "0003", originalCode: "01" }, false), InputError);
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
        const first = (await client.query<{ product_kbn: "1" | "2"; houzin_id: string; body_id: string }>(`
            SELECT product_kbn, houzin_id, body_id::text FROM public.wg_houzin_cust_body
            WHERE del_flg = 0 ORDER BY body_id LIMIT 1
        `)).rows[0];
        assert.ok(first);
        const key = { product: first.product_kbn, identifier: first.houzin_id, bodyId: first.body_id };
        before = await getRecord(key, client);
        historyCount = (await client.query("SELECT COUNT(*)::text AS count FROM public.wg_cust_change_history")).rows[0].count;
        masterCount = (await client.query("SELECT COUNT(*)::text AS count FROM public.m_kbn")).rows[0].count;
        const parsed = parseRecordPatch({
            ...key, headerVersion: before.headerVersion, bodyVersion: before.bodyVersion,
            header: { search_memo1: "__screen_transaction_test__" },
            body: { search_memo1: "__body_transaction_test__", fse_man_days: "1.25" }
        });
        const updated = await updateRecord(client, parsed, TEST_ACTOR);
        assert.equal(updated.changes, 3);
        assert.equal(updated.record.header.search_memo1, "__screen_transaction_test__");
        assert.equal(updated.record.body?.fse_man_days, "1.25");
        assert.equal(updated.record.body?.upd_user, TEST_ACTOR.tanto_code);
        for (const [field, definition] of Object.entries(HEADER_FIELDS)) {
            if (!definition.editable && !["upd_date", "upd_user"].includes(field)) {
                assert.equal(updated.record.header[field], before.header[field], `header ${field}`);
            }
        }
        for (const [field, definition] of Object.entries(BODY_FIELDS)) {
            if (!definition.editable && !["upd_date", "upd_user"].includes(field)) {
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
        const masters = await client.query("SELECT xmin::text AS version FROM public.m_kbn WHERE kbn_type_code='0002' AND kbn_code='1'");
        await assert.rejects(() => saveMaster(client, {
            typeCode: "0002", code: "1", name: "国立版", displayOrder: "1", state: "1", version: masters.rows[0].version
        }, false, TEST_ACTOR), (error: unknown) => error instanceof InputError && error.status === 409);
        const suffix = Date.now().toString(36);
        const input = parseMasterInput({
            typeCode: "0003", code: `TEST_${suffix}`, name: `Rollback test ${suffix}`,
            displayOrder: "99999", state: "0", version: null
        }, true);
        const saved = await saveMaster(client, input, true, TEST_ACTOR);
        assert.ok(saved.some((row) => row.kbn_code === input.code && row.kbn_name === input.name));
        const master = saved.find((row) => row.kbn_code === input.code);
        assert.ok(master?.updated_at && Number.isFinite(Date.parse(master.updated_at)));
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
