export const PRODUCT_CODES = ["001", "002"] as const;
export type ProductCode = (typeof PRODUCT_CODES)[number];
export type FieldValues = Record<string, string | null>;
export const CORPORATION_CREATION_ENABLED = false;

export interface FieldDefinition {
    label: string;
    editCode?: string;
    immutable?: boolean;
    kind?: "text" | "multiline" | "year" | "decimal" | "date" | "datetime";
    maxLength?: number;
    master?: string;
    masterByProduct?: Readonly<Record<ProductCode, string>>;
    required?: boolean;
    hint?: string;
}

export const HEADER_FIELDS: Readonly<Record<string, FieldDefinition>> = {
    product_kbn: { label: "製品区分", editCode: "001", immutable: true, master: "001" },
    houzin_id: { label: "法人識別子", editCode: "002", immutable: true, maxLength: 20 },
    houzin_name: { label: "法人名", editCode: "003", required: true, maxLength: 100 },
    houzin_type_kbn: { label: "法人区分", editCode: "004", master: "002", maxLength: 20 },
    tanto_kyoten_kbn: { label: "担当拠点", editCode: "005", master: "003", maxLength: 20 },
    start_nendo: { label: "初期稼働年度", editCode: "006", kind: "year", maxLength: 4 },
    start_version_kbn: { label: "初期稼働バージョン", editCode: "007", masterByProduct: { "001": "004", "002": "005" }, maxLength: 20 },
    latest_replace_nendo: { label: "直近リプレース年度", editCode: "008", kind: "year", maxLength: 4 },
    latest_replace_type_kbn: { label: "直近リプレース分類", editCode: "009", master: "006", maxLength: 20 },
    current_version_kbn: { label: "現稼働バージョン", editCode: "010", masterByProduct: { "001": "004", "002": "005" }, maxLength: 20 },
    server_os_version_kbn: { label: "サーバOSバージョン", editCode: "011", master: "008", maxLength: 20 },
    hassei_installed_kbn: { label: "発生源導入有無", editCode: "012", master: "009", maxLength: 20 },
    cosminexus_version: { label: "Cosminexusバージョン", editCode: "013", master: "010", maxLength: 50 },
    hassei_auth_method_kbn: { label: "認証方式（発生源）", editCode: "014", master: "012", maxLength: 20 },
    hassei_mail_method_kbn: { label: "メール送信方式（発生源）", editCode: "015", master: "014", maxLength: 20 },
    hassei_smb_version_kbn: { label: "SMBバージョン（発生源）", editCode: "016", master: "015", maxLength: 20 },
    hassei_domain_kbn: { label: "ドメイン参加有無（発生源）", editCode: "017", master: "009", maxLength: 20 },
    cs_auth_method_kbn: { label: "認証方式（C/S）", editCode: "018", master: "013", maxLength: 20 },
    cs_mail_method_kbn: { label: "メール送信方式（C/S）", editCode: "019", master: "014", maxLength: 20 },
    rdgateway_installed_kbn: { label: "RDGateway導入有無", editCode: "020", master: "009", maxLength: 20 },
    mynumber_installed_kbn: { label: "マイナンバー導入有無", editCode: "021", master: "009", maxLength: 20 },
    library_op_installed_kbn: { label: "図書OP導入有無", editCode: "022", master: "009", maxLength: 20 },
    travel_op_installed_kbn: { label: "旅費OP導入有無", editCode: "023", master: "009", maxLength: 20 },
    ekispert_installed_kbn: { label: "駅すぱあと導入有無", editCode: "024", master: "009", maxLength: 20 },
    reward_op_installed_kbn: { label: "謝金OP導入有無", editCode: "025", master: "009", maxLength: 20 },
    kakenhi_op_installed_kbn: { label: "科研費OP導入区分", editCode: "026", master: "009", maxLength: 20 },
    denshi_kessai_op_kbn: { label: "電子決裁OP導入有無", editCode: "027", master: "007", maxLength: 20 },
    denchouhou_op_kbn: { label: "電帳法OP導入有無", editCode: "028", master: "009", maxLength: 20 },
    invoice_op_kbn: { label: "インボイスOP導入有無", editCode: "029", master: "009", maxLength: 20 },
    amazon_op_kbn: { label: "Amazon連携OP導入有無", editCode: "030", master: "009", maxLength: 20 },
    customize_list_path: { label: "カスタマイズ一覧パス", editCode: "031", kind: "multiline", maxLength: 1000 },
    search_memo1: { label: "検索用メモ項目1（ヘッダ）", editCode: "032", kind: "multiline", maxLength: 1000 },
    search_memo2: { label: "検索用メモ項目2（ヘッダ）", editCode: "033", kind: "multiline", maxLength: 1000 },
    search_memo3: { label: "検索用メモ項目3（ヘッダ）", editCode: "034", kind: "multiline", maxLength: 1000 },
    search_memo4: { label: "検索用メモ項目4（ヘッダ）", editCode: "035", kind: "multiline", maxLength: 1000 },
    search_memo5: { label: "検索用メモ項目5（ヘッダ）", editCode: "036", kind: "multiline", maxLength: 1000 },
    ins_date: { label: "登録日時", editCode: "037", immutable: true, kind: "datetime" },
    ins_user: { label: "登録者", editCode: "038", immutable: true },
    upd_date: { label: "更新日時", editCode: "039", immutable: true, kind: "datetime" },
    upd_user: { label: "更新者", editCode: "040", immutable: true }
};

export const BODY_FIELDS: Readonly<Record<string, FieldDefinition>> = {
    product_kbn: { label: "製品区分", editCode: "041", immutable: true, master: "001" },
    houzin_id: { label: "法人識別子", editCode: "042", immutable: true, maxLength: 20 },
    houzin_name: { label: "法人名", editCode: "043", required: true, maxLength: 100 },
    fiscal_year: { label: "会計年度", editCode: "044", kind: "year", required: true, maxLength: 4 },
    customize_no: { label: "カスタマイズ一覧項番", editCode: "045", required: true, maxLength: 50 },
    project_code: { label: "プロジェクトコード", editCode: "046", maxLength: 50 },
    instruction_date: { label: "指図日", editCode: "047", kind: "date", maxLength: 10 },
    instruction_ticket_no: { label: "指図チケット番号", editCode: "048", maxLength: 100 },
    gyoumu: { label: "業務", editCode: "049", master: "017", maxLength: 200 },
    function_content: { label: "機能＋内容", editCode: "050", kind: "multiline", maxLength: 5000 },
    program_name: { label: "プログラム", editCode: "051", kind: "multiline", maxLength: 500 },
    function_type: { label: "機能種別", editCode: "052", master: "016", maxLength: 100 },
    diversion_kbn: { label: "流用", editCode: "053", master: "009", required: true, maxLength: 20 },
    diversion_source_houzin: { label: "流用元法人", editCode: "054", maxLength: 100 },
    linked_system: { label: "連携先システム", editCode: "055", maxLength: 500 },
    status: { label: "ステータス", editCode: "056", master: "018", maxLength: 100 },
    fse_man_days: { label: "FSE工数（人日）", editCode: "057", kind: "decimal", hint: "0以上99999999.99以下、小数点以下2桁まで。" },
    fse_person: { label: "FSE担当", editCode: "058", maxLength: 200 },
    basic_design_date: { label: "基本設計作成日", editCode: "059", kind: "date", maxLength: 10 },
    basic_design_path: { label: "基本設計書格納先", editCode: "060", kind: "multiline", maxLength: 2000 },
    development_man_days: { label: "開発工数", editCode: "061", kind: "decimal" },
    development_person: { label: "開発担当", editCode: "062", maxLength: 200 },
    shipment_date: { label: "出荷日", editCode: "063", kind: "date", maxLength: 10 },
    use_kbn: { label: "使用有無", editCode: "064", master: "009", required: true, maxLength: 20 },
    remarks: { label: "備考", editCode: "065", kind: "multiline", maxLength: 5000 },
    search_memo1: { label: "検索用メモ項目1（ボディ）", editCode: "066", kind: "multiline", maxLength: 1000 },
    search_memo2: { label: "検索用メモ項目2（ボディ）", editCode: "067", kind: "multiline", maxLength: 1000 },
    search_memo3: { label: "検索用メモ項目3（ボディ）", editCode: "068", kind: "multiline", maxLength: 1000 },
    search_memo4: { label: "検索用メモ項目4（ボディ）", editCode: "069", kind: "multiline", maxLength: 1000 },
    search_memo5: { label: "検索用メモ項目5（ボディ）", editCode: "070", kind: "multiline", maxLength: 1000 },
    ins_date: { label: "登録日時", editCode: "071", immutable: true, kind: "datetime" },
    ins_user: { label: "登録者", editCode: "072", immutable: true },
    upd_date: { label: "更新日時", editCode: "073", immutable: true, kind: "datetime" },
    upd_user: { label: "更新者", editCode: "074", immutable: true }
};

export interface MasterRow {
    kbn_type_code: string;
    kbn_type_name: string;
    kbn_code: string;
    kbn_name: string;
    disp_order: string | null;
    del_flg: string;
    func_code1: string | null;
    func_code2: string | null;
    func_code3: string | null;
    func_code4: string | null;
    func_code5: string | null;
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
    importedChoices: { function_type: string[]; gyoumu: string[]; status: string[] };
    legacyChoices: Record<string, { value: string; product?: ProductCode }[]>;
    headerCount: number;
    bodyCount: number;
    latestRegistration: string | null;
}

export type SearchOperator = "eq" | "contains" | "gte" | "lte";
const DEFAULT_SEARCH_COLUMNS = [
    { key: "product_kbn", label: "製品区分", scope: "head", field: "product_kbn" },
    { key: "houzin_id", label: "法人識別子", scope: "head", field: "houzin_id" },
    { key: "houzin_name", label: "法人名", scope: "head", field: "houzin_name" },
    { key: "houzin_type_kbn", label: "法人区分", scope: "head", field: "houzin_type_kbn" },
    { key: "fiscal_year", label: "会計年度", scope: "body", field: "fiscal_year" },
    { key: "customize_no", label: "一覧項番", scope: "body", field: "customize_no" },
    { key: "project_code", label: "プロジェクトコード", scope: "body", field: "project_code" },
    { key: "gyoumu", label: "業務", scope: "body", field: "gyoumu" },
    { key: "function_content", label: "機能内容", scope: "body", field: "function_content" },
    { key: "program_name", label: "プログラム", scope: "body", field: "program_name" },
    { key: "function_type", label: "機能種別", scope: "body", field: "function_type" },
    { key: "status", label: "ステータス", scope: "body", field: "status" }
] as const;
export const SEARCH_COLUMNS = [
    ...DEFAULT_SEARCH_COLUMNS,
    ...Object.entries(HEADER_FIELDS).filter(([field]) =>
        !DEFAULT_SEARCH_COLUMNS.some((column) => column.scope === "head" && column.field === field)
    ).map(([field, definition]) => ({
        key: `head.${field}` as const, label: `${definition.label}（法人/環境情報）`, scope: "head" as const, field
    })),
    ...Object.entries(BODY_FIELDS).filter(([field]) =>
        !DEFAULT_SEARCH_COLUMNS.some((column) => column.scope === "body" && column.field === field)
    ).map(([field, definition]) => ({
        key: `body.${field}` as const, label: `${definition.label}（明細）`, scope: "body" as const, field
    }))
] as const;
export type SearchColumnKey = (typeof SEARCH_COLUMNS)[number]["key"];
export const DEFAULT_SEARCH_COLUMN_KEYS: readonly SearchColumnKey[] = DEFAULT_SEARCH_COLUMNS.map((column) => column.key);
export type SearchTableColumnKey = SearchColumnKey | "actions";
export const DEFAULT_SEARCH_COLUMN_ORDER: readonly SearchTableColumnKey[] = ["actions", ...SEARCH_COLUMNS.map((column) => column.key)];
export const MIN_SEARCH_COLUMN_WIDTH = 60;
export interface SearchColumnLayout {
    order: readonly SearchTableColumnKey[];
    widths: Partial<Record<SearchTableColumnKey, number>>;
}
const searchColumnMap = new Map<SearchColumnKey, (typeof SEARCH_COLUMNS)[number]>(
    SEARCH_COLUMNS.map((column) => [column.key, column])
);

export function searchColumn(key: SearchColumnKey) {
    const column = searchColumnMap.get(key);
    if (!column) throw new InputError("表示項目が不正です。");
    return column;
}

export function parseVisibleSearchColumns(value: unknown): SearchColumnKey[] {
    if (!Array.isArray(value) || value.length === 0 ||
        value.some((key) => typeof key !== "string" || !SEARCH_COLUMNS.some((column) => column.key === key))) {
        throw new InputError("保存された表示項目が不正です。表示項目を選び直してください。");
    }
    return SEARCH_COLUMNS.filter((column) => value.includes(column.key)).map((column) => column.key);
}

export function parseSearchColumnLayout(value: unknown): SearchColumnLayout {
    const input = objectInput(value);
    onlyKeys(input, ["order", "widths"]);
    if (!Array.isArray(input.order) || !input.order.length || input.order.length > DEFAULT_SEARCH_COLUMN_ORDER.length) {
        throw new InputError("保存された列の順序が不正です。列の配置をリセットしてください。");
    }
    const order = input.order.map((key: unknown) => {
        const column = DEFAULT_SEARCH_COLUMN_ORDER.find((known) => known === key);
        if (!column) throw new InputError("保存された列の順序が不正です。列の配置をリセットしてください。");
        return column;
    });
    const widths: SearchColumnLayout["widths"] = {};
    for (const [key, width] of Object.entries(objectInput(input.widths))) {
        const column = DEFAULT_SEARCH_COLUMN_ORDER.find((known) => known === key);
        if (!column || typeof width !== "number" || !Number.isFinite(width) || width < MIN_SEARCH_COLUMN_WIDTH) {
            throw new InputError("保存された列幅が不正です。列の配置をリセットしてください。");
        }
        widths[column] = width;
    }
    return { order: [...new Set([...order, ...DEFAULT_SEARCH_COLUMN_ORDER])], widths };
}

export function moveSearchColumn(
    order: readonly SearchTableColumnKey[], source: SearchTableColumnKey, target: SearchTableColumnKey
): SearchTableColumnKey[] {
    const sourceIndex = order.indexOf(source);
    const targetIndex = order.indexOf(target);
    if (sourceIndex < 0 || targetIndex < 0) throw new InputError("移動する列が不正です。列の配置をリセットしてください。");
    const next = [...order];
    next.splice(sourceIndex, 1);
    next.splice(targetIndex, 0, source);
    return next;
}

export interface SearchFilter { field: string; value: string; operator?: SearchOperator; values?: string[] }
export interface SearchConditions {
    product: string;
    corporationProduct: string;
    identifier: string;
    corporationName: string;
    corporationType: string;
    filters: SearchFilter[];
    sort: SearchColumnKey | "";
    direction: "asc" | "desc";
}

export const INITIAL_SEARCH: SearchConditions = {
    product: "", corporationProduct: "", identifier: "",
    corporationName: "", corporationType: "", filters: [], sort: "", direction: "asc"
};

export const SEARCH_FIELDS = [
    ...Object.entries(BODY_FIELDS).filter(([key]) =>
        !["product_kbn", "houzin_id", "houzin_name"].includes(key)
    ).map(([key, definition]) => ({ id: `body.${key}`, scope: "body" as const, key, ...definition,
        kind: definition.kind === "datetime" ? "date" as const : definition.kind })),
    ...Object.entries(HEADER_FIELDS).filter(([key]) =>
        !["product_kbn", "houzin_id", "houzin_name", "houzin_type_kbn", "ins_date", "ins_user", "upd_date", "upd_user"].includes(key)
    ).map(([key, definition]) => ({ id: `head.${key}`, scope: "head" as const, key, ...definition }))
];

export function searchFields(mode: "edit" | "view") {
    return mode === "edit" ? SEARCH_FIELDS.filter((field) => field.scope === "body") : SEARCH_FIELDS;
}

export function searchConditionsForMode(conditions: SearchConditions, mode: "edit" | "view"): SearchConditions {
    return mode === "edit" ? {
        ...conditions, corporationType: "", filters: conditions.filters.filter((filter) =>
            SEARCH_FIELDS.some((field) => field.id === filter.field && field.scope === "body"))
    } : conditions;
}

export function matchingCorporations(
    corporations: readonly CorporationOption[], identifier: string, product = "", name = ""
): CorporationOption[] {
    const normalizedId = normalizeSearch(identifier);
    const normalizedName = normalizeSearch(name);
    return corporations.filter((row) => (!product || row.product_kbn === product) &&
        normalizeSearch(row.houzin_id).includes(normalizedId) &&
        normalizeSearch(row.houzin_name).includes(normalizedName));
}

export function selectSearchCorporation(conditions: SearchConditions, corporation: CorporationOption): SearchConditions {
    return {
        ...conditions, corporationProduct: corporation.product_kbn,
        identifier: corporation.houzin_id, corporationName: corporation.houzin_name,
        filters: conditions.filters.map((filter) =>
            SEARCH_FIELDS.find((field) => field.id === filter.field)?.masterByProduct &&
            filter.value[3] === ":" && filter.value.slice(0, 3) !== corporation.product_kbn ?
                { ...filter, value: "" } : filter)
    };
}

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
    header: FieldValues;
    body: FieldValues | null;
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

export interface CorporationInput {
    product: ProductCode;
    identifier: string;
    name: string;
    header: FieldValues;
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
    functionCodes: (string | null)[];
}

export function normalizeSearch(value: string): string {
    return value.normalize("NFKC").trim().toLocaleLowerCase("ja-JP");
}

export const FIXED_MASTER_TYPES = ["001", "009", "019"] as const;
export const MASTER_FUNCTION_FIELDS = ["func_code1", "func_code2", "func_code3", "func_code4", "func_code5"] as const;

export function masterType(definition: FieldDefinition, product?: string | null): string | undefined {
    if (definition.masterByProduct) {
        return product === "001" || product === "002" ? definition.masterByProduct[product] : undefined;
    }
    return definition.master;
}

export function immutableEditCode(code: string): boolean {
    return [...Object.values(HEADER_FIELDS), ...Object.values(BODY_FIELDS)]
        .some((field) => field.editCode === code && field.immutable);
}

export function fieldEditable(definition: FieldDefinition, masters: readonly MasterRow[]): boolean {
    if (definition.immutable || !definition.editCode) return false;
    const flag = masters.find((row) => row.kbn_type_code === "019" && row.kbn_code === definition.editCode);
    return flag?.del_flg === "0" && flag.func_code1 === "1";
}

export function validateMasterConfiguration(masters: readonly MasterRow[]) {
    for (let index = 1; index <= 19; index++) {
        const type = String(index).padStart(3, "0");
        if (!masters.some((row) => row.kbn_type_code === type)) {
            throw new InputError(`区分マスター${type}が未登録です。基本設計対応SQLの適用状況を確認してください。`, 503);
        }
    }
    for (const definition of [...Object.values(HEADER_FIELDS), ...Object.values(BODY_FIELDS)]) {
        const flag = masters.find((row) => row.kbn_type_code === "019" && row.kbn_code === definition.editCode);
        if (!flag || (flag.func_code1 !== "0" && flag.func_code1 !== "1")) {
            throw new InputError(`編集可否マスター（019：${definition.editCode}）が未設定です。基本設計対応SQLの適用状況を確認してください。`, 503);
        }
    }
}

export function searchOperators(definition: FieldDefinition): readonly SearchOperator[] {
    if (definition.master || definition.masterByProduct) return ["eq"];
    return ["year", "decimal", "date", "datetime"].includes(definition.kind ?? "") ?
        ["eq", "gte", "lte"] : ["eq", "contains"];
}

export function defaultSearchOperator(definition: FieldDefinition): SearchOperator {
    return searchOperators(definition).includes("contains") ? "contains" : "eq";
}

function searchOperator(value: unknown): value is SearchOperator {
    return value === "eq" || value === "contains" || value === "gte" || value === "lte";
}

export function displayValue(
    value: string | null | undefined,
    definition: FieldDefinition,
    masters: readonly MasterRow[],
    product?: string | null
): string {
    if (value === null || value === undefined || value === "") return "－";
    if (definition.master || definition.masterByProduct) {
        const type = masterType(definition, product);
        if (!type) return `${value}（製品区分未確認）`;
        const row = masters.find((master) =>
            master.kbn_type_code === type && master.kbn_code === value
        );
        return row ? `${row.kbn_name}${row.del_flg === "1" ? "（無効）" : ""}` : `${value}（未対応の既存値）`;
    }
    return definition.kind === "datetime" ? value.replace("T", " ").replace(/(\.\d+)?([+-]\d\d:\d\d)?$/, "") : value;
}

export function searchDisplayValue(row: SearchRow, key: SearchColumnKey, masters: readonly MasterRow[]): string {
    const column = searchColumn(key);
    const definition = (column.scope === "head" ? HEADER_FIELDS : BODY_FIELDS)[column.field];
    return displayValue(searchColumnValue(row, key), definition, masters, row.product_kbn);
}

export function searchColumnValue(row: SearchRow, key: SearchColumnKey): string | null {
    const column = searchColumn(key);
    return (column.scope === "head" ? row.header : row.body)?.[column.field] ?? null;
}

export function createSearchCsv(rows: readonly SearchRow[], masters: readonly MasterRow[]): string {
    function cell(value: string) {
        const safe = /^\s*[=+\-@]/.test(value) || /^[\t\r\n]/.test(value) ? `'${value}` : value;
        return `"${safe.replaceAll('"', '""')}"`;
    }
    return "\uFEFF" + [
        SEARCH_COLUMNS.map((column) => cell(column.label)).join(","),
        ...rows.map((row) => SEARCH_COLUMNS.map(({ key }) =>
            cell(searchColumnValue(row, key) === null || searchColumnValue(row, key) === "" ? "" : searchDisplayValue(row, key, masters))
        ).join(","))
    ].join("\r\n") + "\r\n";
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
    if (value === "1" || value === "2") {
        throw new InputError("製品区分のコード体系が更新されています。入力内容を控えてから画面を再読み込みし、再検索してください。", 409);
    }
    if (value !== "001" && value !== "002") throw new InputError("製品区分を確認してください。");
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

function validDate(value: string): boolean {
    return /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value) && Number(value.slice(0, 4)) > 0 &&
        !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}

function editableValues(value: unknown, definitions: Readonly<Record<string, FieldDefinition>>, masters: readonly MasterRow[]): FieldValues {
    const input = objectInput(value);
    const output: FieldValues = {};
    for (const [key, raw] of Object.entries(input)) {
        const definition = Object.hasOwn(definitions, key) ? definitions[key] : undefined;
        if (!definition || definition.immutable) throw new InputError(`${definition?.label ?? key}は画面から変更できません。`);
        if (!fieldEditable(definition, masters)) {
            throw new InputError(`${definition.label}は区分マスターの編集可否設定により変更できません。`);
        }
        const converted = raw === null ? null : text(raw, definition.label, definition.maxLength ?? 100);
        const result = converted === null || converted.trim() === "" ? null : converted;
        if (definition.required && result === null) throw new InputError(`${definition.label}を選択してください。`);
        if (result !== null && definition.kind === "year" && !/^[0-9]{4}$/.test(result)) {
            throw new InputError(`${definition.label}は西暦4桁で入力してください。`);
        }
        if (result !== null && definition.kind === "decimal" && !/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(result)) {
            throw new InputError(`${definition.label}は0以上99999999.99以下、小数点以下2桁までで入力してください。`);
        }
        if (result !== null && definition.kind === "date" && !validDate(result)) {
            throw new InputError(`${definition.label}は正しい日付で入力してください。`);
        }
        output[key] = result !== null && definition.kind === "decimal" ? Number(result).toFixed(2) : result;
    }
    return output;
}

export function parseRecordPatch(value: unknown, masters: readonly MasterRow[]): RecordPatch {
    const input = objectInput(value);
    onlyKeys(input, ["product", "identifier", "bodyId", "headerVersion", "bodyVersion", "header", "body"]);
    const key = recordKey(input);
    const body = editableValues(input.body, BODY_FIELDS, masters);
    if (key.bodyId === null && Object.keys(body).length) throw new InputError("カスタマイズ明細がない法人です。");
    return {
        ...key, headerVersion: version(input.headerVersion),
        bodyVersion: key.bodyId === null ? null : version(input.bodyVersion),
        header: editableValues(input.header, HEADER_FIELDS, masters), body
    };
}

export function parseCorporationInput(value: unknown, masters: readonly MasterRow[]): CorporationInput {
    const input = objectInput(value);
    onlyKeys(input, ["product", "identifier", "name", "header"]);
    const identifier = text(input.identifier, "法人識別子", 20).trim();
    const name = text(input.name, "法人名", 100).trim();
    if (!identifier || !name) throw new InputError("法人識別子・法人名を入力してください。");
    const header = objectInput(input.header);
    onlyKeys(header, Object.keys(HEADER_FIELDS).filter((key) =>
        !["product_kbn", "houzin_id", "houzin_name"].includes(key)
    ));
    return {
        product: productCode(input.product), identifier, name,
        header: editableValues(header, HEADER_FIELDS, masters)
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
        onlyKeys(filter, ["field", "value", "operator", "values"]);
        const field = text(filter.field, "検索項目", 100);
        const definition = SEARCH_FIELDS.find((entry) => entry.id === field);
        if (!definition) throw new InputError("検索項目が不正です。");
        let value = text(filter.value, "検索値", 1000);
        const operator = filter.operator ?? defaultSearchOperator(definition);
        if (!searchOperator(operator) || !searchOperators(definition).includes(operator)) {
            throw new InputError(`${definition.label}に指定できない演算子です。`);
        }
        let values: string[] | undefined;
        if (filter.values !== undefined) {
            if (field !== "head.tanto_kyoten_kbn" || !Array.isArray(filter.values) ||
                filter.values.length > 1000 || value || operator !== "eq") {
                throw new InputError("担当拠点の複数選択条件を確認してください。");
            }
            values = [...new Set(filter.values.map((entry) => text(entry, "担当拠点", 20)))].filter((entry) => entry !== "");
        }
        if (value && definition.masterByProduct) {
            const selectedProduct = product || corporationProduct;
            if (value.includes(":")) {
                const qualifiedProduct = productCode(value.slice(0, 3));
                if (value[3] !== ":" || !value.slice(4).trim() || (selectedProduct && selectedProduct !== qualifiedProduct)) {
                    throw new InputError("バージョンの製品区分と検索対象が一致しません。");
                }
            } else if (!selectedProduct) {
                throw new InputError("バージョンは製品区分付きの選択肢から指定してください。");
            }
        }
        if (value && definition.kind === "year" && !/^[0-9]{4}$/.test(value)) {
            throw new InputError(`${definition.label}の検索値は西暦4桁で入力してください。`);
        }
        if (value && definition.kind === "decimal") {
            if (!/^(?:0|[1-9]\d{0,7})(?:\.\d{1,2})?$/.test(value)) throw new InputError("工数の検索値を確認してください。");
            value = Number(value).toFixed(2);
        }
        if (value && definition.kind === "date" && !validDate(value)) {
            throw new InputError(`${definition.label}の検索値は正しい日付で入力してください。`);
        }
        return { field, value, operator, ...(values !== undefined ? { values } : {}) };
    });
    const sort = params.get("sort") ?? "";
    const sortColumn = SEARCH_COLUMNS.find((column) => column.key === sort);
    const direction = params.get("direction") ?? "asc";
    if ((sort && !sortColumn) || (direction !== "asc" && direction !== "desc")) {
        throw new InputError("並び替え項目または順序が不正です。");
    }
    const pageText = params.get("page") ?? "1";
    const sizeText = params.get("pageSize") ?? "50";
    if (!/^[1-9]\d{0,5}$/.test(pageText) || !["10", "25", "50", "100"].includes(sizeText)) {
        throw new InputError("表示ページまたは表示件数が不正です。");
    }
    return {
        conditions: {
            product, corporationProduct, identifier,
            corporationName: "", corporationType: text(params.get("corporationType") ?? "", "法人区分", 20),
            filters: parsedFilters, sort: sortColumn?.key ?? "", direction
        },
        page: Number(pageText), pageSize: Number(sizeText)
    };
}

export function parseSearchInput(value: unknown) {
    const input = objectInput(value);
    onlyKeys(input, ["product", "corporationProduct", "identifier", "corporationType", "filters", "page", "pageSize", "sort", "direction", "export"]);
    const params = new URLSearchParams();
    const fields: readonly [string, string, number][] = [
        ["product", "製品区分", 3], ["corporationProduct", "法人の製品区分", 3], ["identifier", "法人識別子", 20],
        ["corporationType", "法人区分", 20], ["sort", "並び替え項目", 100], ["direction", "並び順", 4]
    ];
    for (const [key, label, maximum] of fields) {
        if (input[key] !== undefined) params.set(key, text(input[key], label, maximum));
    }
    if (input.filters !== undefined && !Array.isArray(input.filters)) throw new InputError("検索条件の形式が不正です。");
    params.set("filters", JSON.stringify(input.filters === undefined ? [] : input.filters));
    for (const key of ["page", "pageSize"]) {
        if (input[key] === undefined) continue;
        if (typeof input[key] !== "string" && typeof input[key] !== "number") throw new InputError("表示ページ・件数の形式が不正です。");
        params.set(key, String(input[key]));
    }
    if (input.export !== undefined && input.export !== "csv") throw new InputError("出力形式を確認してください。");
    return { ...parseSearch(params), exportCsv: input.export === "csv" };
}

export function parseMasterInput(value: unknown, creating: boolean): MasterInput {
    const input = objectInput(value);
    onlyKeys(input, ["typeCode", "code", "name", "displayOrder", "state", "version", "functionCodes"]);
    const typeCode = text(input.typeCode, "区分種別コード", 30);
    const code = text(input.code, "コード", 20);
    const name = text(input.name, "名称", 100).trim();
    if (!/^\d{3}$/.test(typeCode) || !/^\d{3}$/.test(code) || !name) {
        throw new InputError("区分種別・コードは3桁の数字、名称は空欄以外で入力してください。");
    }
    const order = input.displayOrder === null || input.displayOrder === "" ? null : text(input.displayOrder, "表示順", 5);
    if (order !== null && !/^\d{1,5}$/.test(order)) throw new InputError("表示順は0〜99999の整数で入力してください。");
    if (input.state !== "0" && input.state !== "1") throw new InputError("状態を選択してください。");
    if (creating && FIXED_MASTER_TYPES.some((type) => type === typeCode)) {
        throw new InputError("この区分は製品仕様・DB制約に対応する固定コードのため追加できません。");
    }
    if (!Array.isArray(input.functionCodes) || input.functionCodes.length !== 5) {
        throw new InputError("機能コード1～5の形式を確認してください。");
    }
    const functionCodes = input.functionCodes.map((entry) =>
        entry === null || entry === "" ? null : text(entry, "機能コード", 20).trim() || null
    );
    if (typeCode === "019") {
        if (functionCodes[0] !== "0" && functionCodes[0] !== "1") {
            throw new InputError("編集可否の機能コード1は0（不可）または1（可）を指定してください。");
        }
        if (immutableEditCode(code) && functionCodes[0] !== "0") {
            throw new InputError("主キー・登録更新情報は編集可能にできません。");
        }
    }
    return {
        typeCode, code, name, displayOrder: order, state: input.state,
        version: creating ? null : version(input.version), functionCodes
    };
}
