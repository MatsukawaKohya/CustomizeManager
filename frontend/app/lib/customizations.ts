export type ProductCode = "1" | "2";
export type FieldValues = Record<string, string | null>;

export interface FieldDefinition {
    label: string;
    editable?: boolean;
    kind?: "text" | "multiline" | "year" | "decimal" | "date" | "datetime";
    maxLength?: number;
    master?: string;
    required?: boolean;
    hint?: string;
}

export const HEADER_FIELDS: Readonly<Record<string, FieldDefinition>> = {
    product_kbn: { label: "製品区分", master: "0002" },
    houzin_id: { label: "法人識別子" },
    houzin_name: { label: "法人名" },
    houzin_type_kbn: { label: "法人区分", editable: true, master: "0001", maxLength: 20 },
    tanto_kyoten_kbn: { label: "担当拠点", editable: true, master: "0003", maxLength: 20 },
    start_nendo: { label: "初期稼働年度", editable: true, kind: "year", maxLength: 4 },
    start_version_kbn: { label: "初期稼働バージョン", editable: true, master: "0013", maxLength: 20 },
    latest_replace_nendo: { label: "直近リプレース年度", editable: true, kind: "year", maxLength: 4 },
    latest_replace_type_kbn: { label: "直近リプレース分類", editable: true, master: "0004", maxLength: 20 },
    current_version_kbn: { label: "現稼働バージョン", editable: true, master: "0013", maxLength: 20 },
    server_os_version_kbn: { label: "サーバOSバージョン", editable: true, master: "0006", maxLength: 20 },
    hassei_installed_kbn: { label: "発生源導入有無", editable: true, master: "0014", maxLength: 20 },
    cosminexus_version: { label: "Cosminexusバージョン", editable: true, maxLength: 50 },
    hassei_auth_method_kbn: { label: "認証方式（発生源）", editable: true, master: "0009", maxLength: 20 },
    hassei_mail_method_kbn: { label: "メール送信方式（発生源）", editable: true, master: "0010", maxLength: 20 },
    hassei_smb_version_kbn: {
        label: "SMBバージョン（発生源）", editable: true, maxLength: 20,
        hint: "専用マスタ未定義。既存の表記（V1、V2など）で入力してください。"
    },
    hassei_domain_kbn: { label: "ドメイン参加有無（発生源）", editable: true, master: "0014", maxLength: 20 },
    cs_auth_method_kbn: { label: "認証方式（C/S）", editable: true, master: "0009", maxLength: 20 },
    cs_mail_method_kbn: { label: "メール送信方式（C/S）", editable: true, master: "0010", maxLength: 20 },
    rdgateway_installed_kbn: { label: "RDGateway導入有無", editable: true, master: "0014", maxLength: 20 },
    mynumber_installed_kbn: { label: "マイナンバー導入有無", editable: true, master: "0014", maxLength: 20 },
    library_op_installed_kbn: { label: "図書OP導入有無", editable: true, master: "0014", maxLength: 20 },
    travel_op_installed_kbn: { label: "旅費OP導入有無", editable: true, master: "0014", maxLength: 20 },
    ekispert_installed_kbn: { label: "駅すぱあと導入有無", editable: true, master: "0014", maxLength: 20 },
    reward_op_installed_kbn: { label: "謝金OP導入有無", editable: true, master: "0014", maxLength: 20 },
    kakenhi_op_installed_kbn: {
        label: "科研費OP導入有無", editable: true, maxLength: 20,
        hint: "専用マスタ未定義。科研／基金化／一部基金化などを入力してください。"
    },
    denshi_kessai_op_kbn: { label: "電子決裁OP導入有無", editable: true, master: "0005", maxLength: 20 },
    denchouhou_op_kbn: { label: "電帳法OP導入有無", editable: true, master: "0014", maxLength: 20 },
    invoice_op_kbn: { label: "インボイスOP導入有無", editable: true, master: "0014", maxLength: 20 },
    amazon_op_kbn: { label: "Amazon連携OP導入有無", editable: true, master: "0014", maxLength: 20 },
    customize_list_path: { label: "カスタマイズ一覧パス", kind: "multiline" },
    search_memo1: { label: "検索用メモ項目1（ヘッダ）", editable: true, kind: "multiline", maxLength: 1000 },
    search_memo2: { label: "検索用メモ項目2（ヘッダ）", editable: true, kind: "multiline", maxLength: 1000 },
    search_memo3: { label: "検索用メモ項目3（ヘッダ）", editable: true, kind: "multiline", maxLength: 1000 },
    search_memo4: { label: "検索用メモ項目4（ヘッダ）", editable: true, kind: "multiline", maxLength: 1000 },
    search_memo5: { label: "検索用メモ項目5（ヘッダ）", editable: true, kind: "multiline", maxLength: 1000 },
    ins_date: { label: "登録日時", kind: "datetime" },
    ins_user: { label: "登録者" },
    upd_date: { label: "更新日時", kind: "datetime" },
    upd_user: { label: "更新者" }
};

export const BODY_FIELDS: Readonly<Record<string, FieldDefinition>> = {
    product_kbn: { label: "製品区分", master: "0002" },
    houzin_id: { label: "法人識別子" },
    houzin_name: { label: "法人名" },
    fiscal_year: { label: "会計年度", kind: "year" },
    customize_no: { label: "カスタマイズ一覧項番" },
    project_code: { label: "プロジェクトコード" },
    instruction_date: { label: "指図日", kind: "date" },
    instruction_ticket_no: { label: "指図チケット番号", editable: true, maxLength: 100 },
    gyoumu: { label: "業務" },
    function_content: { label: "機能＋内容", kind: "multiline" },
    program_name: { label: "プログラム", kind: "multiline" },
    function_type: { label: "機能種別" },
    diversion_kbn: { label: "流用", editable: true, master: "0011", required: true, maxLength: 20 },
    diversion_source_houzin: { label: "流用元法人", editable: true, maxLength: 100 },
    linked_system: {
        label: "連携先システム", editable: true, maxLength: 500,
        hint: "専用マスタ未定義のため、システム名・ベンダー等を入力してください。"
    },
    status: { label: "ステータス" },
    fse_man_days: {
        label: "FSE工数（人日）", editable: true, kind: "decimal",
        hint: "DBの単位は人日。0以上、小数点以下2桁まで。"
    },
    fse_person: { label: "FSE担当" },
    basic_design_date: { label: "基本設計作成日", kind: "date" },
    basic_design_path: { label: "基本設計書格納先", kind: "multiline" },
    development_man_days: { label: "開発工数（今回取込分は保留）", kind: "decimal" },
    development_person: { label: "開発担当" },
    shipment_date: { label: "出荷日", kind: "date" },
    use_kbn: { label: "使用有無", editable: true, master: "0012", required: true, maxLength: 20 },
    remarks: { label: "備考", editable: true, kind: "multiline", maxLength: 100000 },
    search_memo1: { label: "検索用メモ項目1（ボディ）", editable: true, kind: "multiline", maxLength: 1000 },
    search_memo2: { label: "検索用メモ項目2（ボディ）", editable: true, kind: "multiline", maxLength: 1000 },
    search_memo3: { label: "検索用メモ項目3（ボディ）", editable: true, kind: "multiline", maxLength: 1000 },
    search_memo4: { label: "検索用メモ項目4（ボディ）", editable: true, kind: "multiline", maxLength: 1000 },
    search_memo5: { label: "検索用メモ項目5（ボディ）", editable: true, kind: "multiline", maxLength: 1000 },
    ins_date: { label: "登録日時", kind: "datetime" },
    ins_user: { label: "登録者" },
    upd_date: { label: "更新日時", kind: "datetime" },
    upd_user: { label: "更新者" }
};

export interface MasterRow {
    kbn_type_code: string;
    kbn_type_name: string;
    kbn_code: string;
    kbn_name: string;
    disp_order: string | null;
    del_flg: string;
    version: string;
    updated_at: string | null;
}

export interface CorporationOption {
    product_kbn: ProductCode;
    houzin_id: string;
    houzin_name: string;
    houzin_type_kbn: string | null;
}

export interface Metadata {
    masters: MasterRow[];
    corporations: CorporationOption[];
    importedChoices: { function_type: string[]; status: string[] };
    headerCount: number;
    bodyCount: number;
    latestRegistration: string | null;
}

export interface SearchFilter { field: string; value: string }
export interface SearchConditions {
    product: string;
    corporationProduct: string;
    identifier: string;
    corporationName: string;
    corporationType: string;
    filters: SearchFilter[];
}

export const INITIAL_SEARCH: SearchConditions = {
    product: "", corporationProduct: "", identifier: "",
    corporationName: "", corporationType: "", filters: []
};

export const SEARCH_FIELDS = [
    ...Object.entries(BODY_FIELDS).filter(([key]) =>
        !["product_kbn", "houzin_id", "houzin_name", "ins_date", "ins_user", "upd_date", "upd_user"].includes(key)
    ).map(([key, definition]) => ({ id: `body.${key}`, scope: "body" as const, key, ...definition })),
    ...Object.entries(HEADER_FIELDS).filter(([key]) =>
        !["product_kbn", "houzin_id", "houzin_name", "houzin_type_kbn", "ins_date", "ins_user", "upd_date", "upd_user"].includes(key)
    ).map(([key, definition]) => ({ id: `head.${key}`, scope: "head" as const, key, ...definition }))
];

export interface SearchRow extends CorporationOption {
    body_id: string | null;
    fiscal_year: string | null;
    customize_no: string | null;
    project_code: string | null;
    gyoumu: string | null;
    function_content: string | null;
    program_name: string | null;
    function_type: string | null;
    status: string | null;
}

export interface SearchResult {
    rows: SearchRow[];
    total: number;
    page: number;
    pageSize: number;
}

export interface RecordKey { product: ProductCode; identifier: string; bodyId: string | null }
export interface RecordDetail extends RecordKey {
    header: FieldValues;
    body: FieldValues | null;
    headerVersion: string;
    bodyVersion: string | null;
}
export interface RecordPatch extends RecordKey {
    headerVersion: string;
    bodyVersion: string | null;
    header: FieldValues;
    body: FieldValues;
}

export interface HistoryRow {
    history_id: string;
    entity_type: "head" | "body" | "master";
    field_label: string;
    old_value: string | null;
    new_value: string | null;
    changed_at: string;
    changed_by: string;
    changed_by_name: string | null;
}

export interface MasterInput {
    typeCode: string;
    code: string;
    name: string;
    displayOrder: string | null;
    state: "0" | "1";
    version: string | null;
}

export function normalizeSearch(value: string): string {
    return value.normalize("NFKC").trim().toLocaleLowerCase("ja-JP");
}

export function displayValue(
    value: string | null | undefined,
    definition: FieldDefinition,
    masters: readonly MasterRow[]
): string {
    if (value === null || value === undefined || value === "") return "－";
    if (definition.master) {
        const row = masters.find((master) =>
            master.kbn_type_code === definition.master && master.kbn_code === value
        );
        return row ? `${row.kbn_name}${row.del_flg === "1" ? "（無効）" : ""}` : `${value}（マスタ未登録）`;
    }
    return definition.kind === "datetime" ? value.replace("T", " ").replace(/(\.\d+)?([+-]\d\d:\d\d)?$/, "") : value;
}

export class InputError extends Error {
    readonly status: number;
    constructor(message: string, status = 400) {
        super(message);
        this.name = "InputError";
        this.status = status;
    }
}

export function validateWriteOrigin(origin: string | null, host: string | null, protocol: string, fetchSite: string | null) {
    const forbidden = () => new InputError("別のサイトからの更新は受け付けません。", 403);
    if (fetchSite === "cross-site") throw forbidden();
    if (!origin) return;
    if (!host) throw forbidden();
    let expected: URL;
    let supplied: URL;
    try {
        expected = new URL(`${protocol}//${host}`);
        supplied = new URL(origin);
    } catch { throw forbidden(); }
    if (supplied.origin !== origin || supplied.origin !== expected.origin) throw forbidden();
}

export function objectInput(value: unknown): Record<string, unknown> {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        throw new InputError("入力内容の形式が不正です。");
    }
    return value as Record<string, unknown>;
}

function onlyKeys(value: Record<string, unknown>, keys: readonly string[]) {
    if (Object.keys(value).some((key) => !keys.includes(key))) {
        throw new InputError("許可されていない入力項目が含まれています。");
    }
}

function text(value: unknown, label: string, maximum: number): string {
    if (typeof value !== "string" || [...value].length > maximum || value.includes("\0")) {
        throw new InputError(`${label}の形式または文字数を確認してください。`);
    }
    return value;
}

export function productCode(value: unknown): ProductCode {
    if (value !== "1" && value !== "2") throw new InputError("製品区分を確認してください。");
    return value;
}

export function recordKey(value: Record<string, unknown>): RecordKey {
    const identifier = text(value.identifier, "法人識別子", 20);
    if (!identifier.trim()) throw new InputError("法人識別子を指定してください。");
    const bodyId = value.bodyId === null || value.bodyId === undefined || value.bodyId === "" ?
        null : text(value.bodyId, "ボディID", 19);
    if (bodyId !== null && (!/^[1-9]\d*$/.test(bodyId) || BigInt(bodyId) > BigInt("9223372036854775807"))) {
        throw new InputError("ボディIDを確認してください。");
    }
    return { product: productCode(value.product), identifier, bodyId };
}

function version(value: unknown): string {
    const result = text(value, "更新確認情報", 10);
    if (!/^\d{1,10}$/.test(result)) throw new InputError("詳細を再取得してから保存してください。");
    return result;
}

function editableValues(value: unknown, definitions: Readonly<Record<string, FieldDefinition>>): FieldValues {
    const input = objectInput(value);
    const output: FieldValues = {};
    for (const [key, raw] of Object.entries(input)) {
        const definition = Object.hasOwn(definitions, key) ? definitions[key] : undefined;
        if (!definition?.editable) throw new InputError(`${definition?.label ?? key}は画面から変更できません。`);
        const converted = raw === null ? null : text(raw, definition.label, definition.maxLength ?? 100);
        const result = converted === null || converted.trim() === "" ? null : converted;
        if (definition.required && result === null) throw new InputError(`${definition.label}を選択してください。`);
        if (result !== null && definition.kind === "year" && !/^[0-9]{4}$/.test(result)) {
            throw new InputError(`${definition.label}は西暦4桁で入力してください。`);
        }
        if (result !== null && definition.kind === "decimal" && !/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(result)) {
            throw new InputError(`${definition.label}は0以上99999999.99以下、小数点以下2桁までで入力してください。`);
        }
        output[key] = result !== null && definition.kind === "decimal" ? Number(result).toFixed(2) : result;
    }
    return output;
}

export function parseRecordPatch(value: unknown): RecordPatch {
    const input = objectInput(value);
    onlyKeys(input, ["product", "identifier", "bodyId", "headerVersion", "bodyVersion", "header", "body"]);
    const key = recordKey(input);
    const body = editableValues(input.body, BODY_FIELDS);
    if (key.bodyId === null && Object.keys(body).length) throw new InputError("カスタマイズ明細がない法人です。");
    return {
        ...key, headerVersion: version(input.headerVersion),
        bodyVersion: key.bodyId === null ? null : version(input.bodyVersion),
        header: editableValues(input.header, HEADER_FIELDS), body
    };
}

export function parseSearch(params: URLSearchParams): { conditions: SearchConditions; page: number; pageSize: number } {
    const product = params.get("product") ?? "";
    const corporationProduct = params.get("corporationProduct") ?? "";
    if (product) productCode(product);
    if (corporationProduct) productCode(corporationProduct);
    const identifier = text(params.get("identifier") ?? "", "法人識別子", 20);
    if (identifier && !corporationProduct) throw new InputError("法人を製品区分と組み合わせて選択してください。");
    if (product && corporationProduct && product !== corporationProduct) throw new InputError("製品区分と選択した法人が一致しません。");
    const rawFilters = params.get("filters") ?? "[]";
    if (rawFilters.length > 30000) throw new InputError("検索条件が長すぎます。");
    let filters: unknown;
    try { filters = JSON.parse(rawFilters); } catch { throw new InputError("検索条件の形式が不正です。"); }
    if (!Array.isArray(filters) || filters.length > 20) throw new InputError("追加検索条件は20件までです。");
    const parsedFilters = filters.map((rawFilter) => {
        const filter = objectInput(rawFilter);
        onlyKeys(filter, ["field", "value"]);
        const field = text(filter.field, "検索項目", 100);
        const definition = SEARCH_FIELDS.find((entry) => entry.id === field);
        if (!definition) throw new InputError("検索項目が不正です。");
        let value = text(filter.value, "検索値", 1000);
        if (value && definition.kind === "year" && !/^[0-9]{4}$/.test(value)) {
            throw new InputError(`${definition.label}の検索値は西暦4桁で入力してください。`);
        }
        if (value && definition.kind === "decimal") {
            if (!/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(value)) throw new InputError("工数の検索値を確認してください。");
            value = Number(value).toFixed(2);
        }
        if (value && definition.kind === "date" && (!/^\d{4}-\d{2}-\d{2}$/.test(value) ||
            Number.isNaN(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)) {
            throw new InputError(`${definition.label}の検索値は正しい日付で入力してください。`);
        }
        return { field, value };
    });
    const pageText = params.get("page") ?? "1";
    const sizeText = params.get("pageSize") ?? "50";
    if (!/^[1-9]\d{0,5}$/.test(pageText) || !["10", "25", "50", "100"].includes(sizeText)) {
        throw new InputError("表示ページまたは表示件数が不正です。");
    }
    return {
        conditions: {
            product, corporationProduct, identifier,
            corporationName: "", corporationType: text(params.get("corporationType") ?? "", "法人区分", 20),
            filters: parsedFilters
        },
        page: Number(pageText), pageSize: Number(sizeText)
    };
}

export function parseMasterInput(value: unknown, creating: boolean): MasterInput {
    const input = objectInput(value);
    onlyKeys(input, ["typeCode", "code", "name", "displayOrder", "state", "version"]);
    const typeCode = text(input.typeCode, "区分種別コード", 30);
    const code = text(input.code, "コード", 20);
    const name = text(input.name, "名称", 100).trim();
    if (!/^[A-Za-z0-9_-]+$/.test(typeCode) || !/^[A-Za-z0-9_-]+$/.test(code) || !name) {
        throw new InputError("区分種別・コード・名称を確認してください。");
    }
    const order = input.displayOrder === null || input.displayOrder === "" ? null : text(input.displayOrder, "表示順", 5);
    if (order !== null && !/^\d{1,5}$/.test(order)) throw new InputError("表示順は0〜99999の整数で入力してください。");
    if (input.state !== "0" && input.state !== "1") throw new InputError("状態を選択してください。");
    if (creating && ["0002", "0011", "0012", "0014"].includes(typeCode)) {
        throw new InputError("この区分は製品仕様・DB制約に対応する固定コードのため追加できません。");
    }
    return {
        typeCode, code, name, displayOrder: order, state: input.state,
        version: creating ? null : version(input.version)
    };
}
