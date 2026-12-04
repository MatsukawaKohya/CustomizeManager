import "server-only";
import { Pool, type PoolClient } from "pg";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import {
    BODY_FIELDS, HEADER_FIELDS, InputError, SEARCH_FIELDS,
    normalizeSearch,
    type CorporationOption, type FieldDefinition, type FieldValues,
    type HistoryRow, type MasterInput, type MasterRow, type Metadata,
    type RecordDetail, type RecordKey, type RecordPatch,
    type SearchConditions, type SearchResult
} from "./customizations.ts";
import { requireRole, type SessionUser } from "./staff.ts";

type Executor = Pool | PoolClient;
let databasePool: Pool | undefined;

export class DatabaseConfigurationError extends Error {
    constructor() {
        super("サーバーのDB接続設定を利用できません。管理者に確認してください。");
        this.name = "DatabaseConfigurationError";
    }
}

export function getDatabasePool(): Pool {
    if (!databasePool) {
        if (!process.env.CUSTOMIZE_MANAGER_DATABASE_URL && !process.env.DATABASE_URL &&
            !process.env.PGPASSWORD && !process.env.DB_PASSWORD) {
            const environment = [
                resolve(process.cwd(), "../backend/.env"),
                resolve(process.cwd(), "backend/.env")
            ].find((path) => existsSync(path));
            if (environment) process.loadEnvFile(environment);
        }
        const connectionString = process.env.CUSTOMIZE_MANAGER_DATABASE_URL || process.env.DATABASE_URL;
        if (!connectionString && (
            !(process.env.PGHOST || process.env.DB_HOST) ||
            !(process.env.PGDATABASE || process.env.DB_NAME) ||
            !(process.env.PGUSER || process.env.DB_USER) ||
            !(process.env.PGPASSWORD || process.env.DB_PASSWORD)
        )) throw new DatabaseConfigurationError();
        databasePool = new Pool({
            ...(connectionString ? { connectionString } : {
                host: process.env.PGHOST || process.env.DB_HOST,
                port: Number(process.env.PGPORT || process.env.DB_PORT || "5432"),
                database: process.env.PGDATABASE || process.env.DB_NAME,
                user: process.env.PGUSER || process.env.DB_USER,
                password: process.env.PGPASSWORD || process.env.DB_PASSWORD,
                ssl: ["require", "verify-ca", "verify-full"].includes(
                    process.env.PGSSLMODE || process.env.DB_SSLMODE || "disable"
                ) ? { rejectUnauthorized: true } : false
            }),
            application_name: "CustomizeManager",
            max: 5, connectionTimeoutMillis: 5000,
            statement_timeout: 15000, idleTimeoutMillis: 30000
        });
        databasePool.on("error", (error: Error) => {
            console.error(`[CustomizeManager] DB待機接続エラー: ${error.name}`);
        });
    }
    return databasePool;
}

export async function inTransaction<T>(operation: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await getDatabasePool().connect();
    try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5s'");
        const result = await operation(client);
        await client.query("COMMIT");
        return result;
    } catch (error: unknown) {
        try { await client.query("ROLLBACK"); }
        catch (rollbackError: unknown) {
            console.error("[CustomizeManager] DBロールバック失敗", rollbackError instanceof Error ? rollbackError.name : "UnknownError");
        }
        throw error;
    } finally { client.release(); }
}

export async function getMasters(executor: Executor = getDatabasePool()): Promise<MasterRow[]> {
    return (await executor.query<MasterRow>(`
        SELECT m.kbn_type_code, m.kbn_type_name, m.kbn_code, m.kbn_name,
            m.disp_order::text, m.del_flg::text, m.xmin::text AS version,
            (SELECT to_jsonb(MAX(changed_at)) #>> '{}' FROM public.wg_cust_change_history history
             WHERE history.entity_type = 'master' AND history.master_type_code = m.kbn_type_code
                AND history.entity_id = m.kbn_code) AS updated_at
        FROM public.m_kbn m
        ORDER BY m.kbn_type_code, m.disp_order NULLS LAST, m.kbn_code
    `)).rows;
}

export async function getMetadata(): Promise<Metadata> {
    const pool = getDatabasePool();
    const [masters, corporations, counts, choices] = await Promise.all([
        getMasters(pool),
        pool.query<CorporationOption>(`
            SELECT product_kbn, houzin_id, houzin_name, houzin_type_kbn
            FROM public.wg_houzin_cust_head WHERE del_flg = 0 AND product_kbn IN ('1', '2')
            ORDER BY product_kbn, houzin_id
        `),
        pool.query<{ header_count: number; body_count: number; latest: string | null }>(`
            SELECT (SELECT COUNT(*)::integer FROM public.wg_houzin_cust_head WHERE del_flg = 0) AS header_count,
                COUNT(*)::integer AS body_count, MAX(ins_date)::text AS latest
            FROM public.wg_houzin_cust_body WHERE del_flg = 0
        `),
        pool.query<{ function_type: string[]; status: string[] }>(`
            SELECT
                ARRAY(SELECT DISTINCT function_type FROM public.wg_houzin_cust_body
                    WHERE del_flg = 0 AND function_type IS NOT NULL ORDER BY function_type) AS function_type,
                ARRAY(SELECT DISTINCT status FROM public.wg_houzin_cust_body
                    WHERE del_flg = 0 AND status IS NOT NULL ORDER BY status) AS status
        `)
    ]);
    return {
        masters, corporations: corporations.rows,
        importedChoices: choices.rows[0],
        headerCount: counts.rows[0].header_count,
        bodyCount: counts.rows[0].body_count,
        latestRegistration: counts.rows[0].latest
    };
}

export function searchWhere(conditions: SearchConditions): { clause: string; values: string[] } {
    const predicates = ["h.del_flg = 0", "h.product_kbn IN ('1', '2')"];
    const values: string[] = [];
    function equal(column: string, value: string) {
        values.push(value);
        predicates.push(`${column} = $${values.length}`);
    }
    if (conditions.product) equal("h.product_kbn", conditions.product);
    if (conditions.identifier) {
        equal("h.product_kbn", conditions.corporationProduct);
        equal("h.houzin_id", conditions.identifier);
    }
    if (conditions.corporationType) equal("h.houzin_type_kbn", conditions.corporationType);
    for (const filter of conditions.filters) {
        if (!filter.value.trim()) continue;
        const definition = SEARCH_FIELDS.find((field) => field.id === filter.field);
        if (!definition) throw new InputError("検索項目が不正です。");
        const column = `${definition.scope === "head" ? "h" : "b"}."${definition.key}"`;
        if (definition.master || ["year", "date", "decimal"].includes(definition.kind ?? "")) {
            equal(`${column}::text`, filter.value);
        } else {
            values.push(normalizeSearch(filter.value));
            predicates.push(`STRPOS(LOWER(NORMALIZE(COALESCE(${column}::text, ''), NFKC)), $${values.length}) > 0`);
        }
    }
    return { clause: predicates.join(" AND "), values };
}

export async function searchRecords(
    conditions: SearchConditions, page: number, pageSize: number,
    executor: Executor = getDatabasePool()
): Promise<SearchResult> {
    const { clause, values } = searchWhere(conditions);
    const result = await executor.query<Pick<SearchResult, "rows" | "total">>(`
        WITH matching AS MATERIALIZED (
            SELECT h.product_kbn, h.houzin_id, h.houzin_name, h.houzin_type_kbn,
                b.body_id::text, b.fiscal_year, b.customize_no, b.project_code, b.gyoumu,
                b.function_content, b.program_name, b.function_type, b.status
            FROM public.wg_houzin_cust_head h
            LEFT JOIN public.wg_houzin_cust_body b ON b.product_kbn = h.product_kbn
                AND b.houzin_id = h.houzin_id AND b.del_flg = 0
            WHERE ${clause}
        ), selected AS (
            SELECT * FROM matching
            ORDER BY product_kbn, houzin_id, fiscal_year DESC NULLS LAST,
                SUBSTRING(customize_no FROM '^[0-9]{1,9}')::integer NULLS LAST,
                customize_no, body_id::bigint
            LIMIT $${values.length + 1} OFFSET $${values.length + 2}
        )
        SELECT (SELECT COUNT(*)::integer FROM matching) AS total,
            COALESCE((SELECT jsonb_agg(to_jsonb(selected)) FROM selected), '[]'::jsonb) AS rows
    `, [...values, pageSize, (page - 1) * pageSize]);
    return { ...result.rows[0], page, pageSize };
}

export async function getRecord(
    key: RecordKey, executor: Executor = getDatabasePool()
): Promise<RecordDetail> {
    const result = await executor.query<{
        header: FieldValues; body: FieldValues | null;
        header_version: string; body_version: string | null;
    }>(`
        SELECT
            (SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each_text(to_jsonb(h)) e) AS header,
            (SELECT jsonb_object_agg(e.key, e.value) FROM jsonb_each_text(to_jsonb(b)) e) AS body,
            h.xmin::text AS header_version, b.xmin::text AS body_version
        FROM public.wg_houzin_cust_head h
        LEFT JOIN public.wg_houzin_cust_body b ON b.product_kbn = h.product_kbn
            AND b.houzin_id = h.houzin_id AND b.body_id = $3::bigint AND b.del_flg = 0
        WHERE h.product_kbn = $1 AND h.houzin_id = $2 AND h.del_flg = 0
    `, [key.product, key.identifier, key.bodyId]);
    const row = result.rows[0];
    if (!row || (key.bodyId !== null && row.body === null)) {
        throw new InputError("指定された法人・カスタマイズ情報が見つかりません。再検索してください。", 404);
    }
    return { ...key, header: row.header, body: row.body, headerVersion: row.header_version, bodyVersion: row.body_version };
}

async function writeHistory(
    client: PoolClient,
    entity: { type: "head" | "body" | "master"; id: string; product?: string; identifier?: string; masterType?: string },
    field: string, label: string, oldValue: string | null, newValue: string | null, actor: string
) {
    await client.query(`
        INSERT INTO public.wg_cust_change_history (
            entity_type, entity_id, product_kbn, houzin_id, master_type_code,
            field_name, field_label, old_value, new_value, changed_by
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
    `, [entity.type, entity.id, entity.product ?? null, entity.identifier ?? null, entity.masterType ?? null,
        field, label, oldValue, newValue, actor]);
}

function changedValues(values: FieldValues, current: FieldValues, fields: Readonly<Record<string, FieldDefinition>>): FieldValues {
    return Object.fromEntries(Object.entries(values).filter(([field, value]) => {
        const previous = current[field] ?? null;
        return fields[field].kind === "decimal" && value !== null && previous !== null ?
            Number(value) !== Number(previous) : value !== previous;
    }));
}

async function validateMasters(client: PoolClient, values: FieldValues, fields: Readonly<Record<string, FieldDefinition>>) {
    for (const [field, value] of Object.entries(values)) {
        const definition = fields[field];
        if (!definition.master || value === null) continue;
        const result = await client.query(`
            SELECT 1 FROM public.m_kbn WHERE kbn_type_code = $1 AND kbn_code = $2 AND del_flg = 0 FOR SHARE
        `, [definition.master, value]);
        if (result.rowCount !== 1) {
            throw new InputError(`${definition.label}の選択肢が無効または未登録です。再取得してください。`, 409);
        }
    }
}

export async function updateRecord(client: PoolClient, patch: RecordPatch, actor: SessionUser): Promise<{ record: RecordDetail; changes: number }> {
    requireRole(actor, ["admin", "editor"]);
    const locked = await client.query(`
        SELECT 1 FROM public.wg_houzin_cust_head
        WHERE product_kbn = $1 AND houzin_id = $2 AND del_flg = 0 FOR UPDATE
    `, [patch.product, patch.identifier]);
    if (locked.rowCount !== 1) throw new InputError("法人情報が見つかりません。", 404);
    if (patch.bodyId !== null) {
        await client.query(`
            SELECT 1 FROM public.wg_houzin_cust_body
            WHERE product_kbn = $1 AND houzin_id = $2 AND body_id = $3 AND del_flg = 0 FOR UPDATE
        `, [patch.product, patch.identifier, patch.bodyId]);
    }
    const current = await getRecord(patch, client);
    if (current.headerVersion !== patch.headerVersion || current.bodyVersion !== patch.bodyVersion) {
        throw new InputError("ほかの操作で更新されています。入力内容を控えてから、詳細を再取得してください。", 409);
    }
    const header = changedValues(patch.header, current.header, HEADER_FIELDS);
    const body = changedValues(patch.body, current.body ?? {}, BODY_FIELDS);
    await validateMasters(client, header, HEADER_FIELDS);
    await validateMasters(client, body, BODY_FIELDS);
    for (const [scope, values, fields, previous] of [
        ["head", header, HEADER_FIELDS, current.header],
        ["body", body, BODY_FIELDS, current.body ?? {}]
    ] as const) {
        const entries = Object.entries(values);
        if (!entries.length) continue;
        const assignments = entries.map(([field], index) => `"${field}" = $${index + 1}`);
        const params: (string | null)[] = entries.map(([, value]) => value);
        params.push(actor.tanto_code, patch.product, patch.identifier);
        const length = entries.length;
        let where = `product_kbn = $${length + 2} AND houzin_id = $${length + 3}`;
        if (scope === "body") {
            params.push(patch.bodyId);
            where += ` AND body_id = $${params.length}`;
        }
        const result = await client.query(`
            UPDATE public.wg_houzin_cust_${scope}
            SET ${assignments.join(", ")}, upd_date = LOCALTIMESTAMP, upd_user = $${length + 1}
            WHERE ${where} AND del_flg = 0
        `, params);
        if (result.rowCount !== 1) throw new InputError("更新対象が変更されています。再取得してください。", 409);
        for (const [field, value] of entries) {
            await writeHistory(client, {
                type: scope, id: scope === "head" ? patch.identifier : patch.bodyId ?? "",
                product: patch.product, identifier: patch.identifier
            }, field, fields[field].label, previous[field] ?? null, value, actor.tanto_code);
        }
    }
    return { record: await getRecord(patch, client), changes: Object.keys(header).length + Object.keys(body).length };
}

export async function getHistory(key: RecordKey, executor: Executor = getDatabasePool()): Promise<HistoryRow[]> {
    await getRecord(key, executor);
    return (await executor.query<HistoryRow>(`
        SELECT h.history_id::text, h.entity_type, h.field_label, h.old_value, h.new_value,
            to_jsonb(h.changed_at) #>> '{}' AS changed_at, h.changed_by, t.tanto_name AS changed_by_name
        FROM public.wg_cust_change_history h LEFT JOIN public.m_tanto t ON t.tanto_code = h.changed_by
        WHERE h.product_kbn = $1 AND h.houzin_id = $2
            AND (h.entity_type = 'head' OR (h.entity_type = 'body' AND h.entity_id = $3))
        ORDER BY h.history_id DESC LIMIT 20
    `, [key.product, key.identifier, key.bodyId])).rows;
}

async function masterIsUsed(client: PoolClient, type: string, code: string): Promise<boolean> {
    for (const [scope, definitions] of [["head", HEADER_FIELDS], ["body", BODY_FIELDS]] as const) {
        const fields = Object.entries(definitions).filter(([, definition]) => definition.master === type).map(([field]) => field);
        if (!fields.length) continue;
        const result = await client.query(`
            SELECT 1 FROM public.wg_houzin_cust_${scope}
            WHERE del_flg = 0 AND (${fields.map((field) => `"${field}" = $1`).join(" OR ")}) LIMIT 1
        `, [code]);
        if (result.rowCount) return true;
    }
    return false;
}

export async function saveMaster(client: PoolClient, input: MasterInput, creating: boolean, actor: SessionUser): Promise<MasterRow[]> {
    requireRole(actor, ["admin"]);
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))", [`CustomizeManager:master:${input.typeCode}`]);
    const type = await client.query<{ kbn_type_name: string }>(
        "SELECT DISTINCT kbn_type_name FROM public.m_kbn WHERE kbn_type_code = $1", [input.typeCode]
    );
    if (type.rows.length !== 1) throw new InputError("区分種別が未登録、または名称が不統一です。", 409);
    const found = await client.query<MasterRow>(`
        SELECT kbn_type_code, kbn_type_name, kbn_code, kbn_name, disp_order::text, del_flg::text,
            xmin::text AS version FROM public.m_kbn WHERE kbn_type_code = $1 AND kbn_code = $2 FOR UPDATE
    `, [input.typeCode, input.code]);
    const previous = found.rows[0];
    if (creating ? Boolean(previous) : !previous) throw new InputError(creating ? "同じコードがすでに登録されています。" : "マスタが見つかりません。", 409);
    if (!creating && previous.version !== input.version) throw new InputError("マスタが更新されています。再取得してください。", 409);
    const duplicate = await client.query(`
        SELECT 1 FROM public.m_kbn WHERE kbn_type_code = $1 AND kbn_code <> $2
            AND LOWER(NORMALIZE(BTRIM(kbn_name), NFKC)) = $3 LIMIT 1
    `, [input.typeCode, input.code, normalizeSearch(input.name)]);
    if (duplicate.rowCount) throw new InputError("同じ名称の選択肢がすでにあります。既存のコードを使用してください。", 409);
    if (input.state === "1" && await masterIsUsed(client, input.typeCode, input.code)) {
        throw new InputError("使用中のコードは無効にできません。参照しているデータを先に確認してください。", 409);
    }
    const values: FieldValues = {
        kbn_name: input.name,
        disp_order: input.displayOrder === null ? null : String(Number(input.displayOrder)),
        del_flg: input.state
    };
    const labels: Record<string, string> = { kbn_name: "名称", disp_order: "表示順", del_flg: "状態" };
    if (!creating && previous && previous.kbn_name === values.kbn_name &&
        previous.disp_order === values.disp_order && previous.del_flg === values.del_flg) {
        return getMasters(client);
    }
    if (creating) {
        await client.query(`
            INSERT INTO public.m_kbn (kbn_type_code, kbn_type_name, kbn_code, kbn_name, disp_order, del_flg)
            VALUES ($1,$2,$3,$4,$5,$6)
        `, [input.typeCode, type.rows[0].kbn_type_name, input.code, values.kbn_name, values.disp_order, values.del_flg]);
    } else {
        await client.query(`
            UPDATE public.m_kbn SET kbn_name = $3, disp_order = $4, del_flg = $5
            WHERE kbn_type_code = $1 AND kbn_code = $2
        `, [input.typeCode, input.code, values.kbn_name, values.disp_order, values.del_flg]);
    }
    for (const field of ["kbn_name", "disp_order", "del_flg"] as const) {
        const old = previous?.[field] ?? null;
        if (old !== values[field]) {
            await writeHistory(client, { type: "master", id: input.code, masterType: input.typeCode },
                field, labels[field], old, values[field], actor.tanto_code);
        }
    }
    return getMasters(client);
}
