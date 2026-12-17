import { defaultSearchOperator, INITIAL_SEARCH, masterType, PRODUCT_CODES, SEARCH_FIELDS, searchFields, searchOperators,
    type FieldDefinition, type Metadata, type SearchConditions, type SearchFilter, type SearchOperator } from "../lib/customizations";

export function SearchPanel({ prefix, conditions, metadata, disabled, onChange, onSelect, onSearch }: {
    prefix: string; conditions: SearchConditions; metadata: Metadata | null; disabled: boolean;
    onChange: (value: SearchConditions) => void; onSelect: () => void; onSearch: () => void;
}) {
    function updateFilter(index: number, patch: Partial<SearchFilter>) {
        onChange({ ...conditions, filters: conditions.filters.map((filter, i) => i === index ? { ...filter, ...patch } : filter) });
    }
    const options = (type: string) => metadata?.masters.filter((master) => master.kbn_type_code === type) ?? [];
    const availableFields = searchFields(prefix === "edit" ? "edit" : "view");
    const product = conditions.product || conditions.corporationProduct;
    const operatorNames: Record<SearchOperator, string> = { eq: "完全一致", contains: "部分一致", gte: "以上", lte: "以下" };
    function choices(definition: FieldDefinition, field: string) {
        const rows = definition.masterByProduct ?
            PRODUCT_CODES.filter((code) => !product || product === code).flatMap((code) =>
                options(masterType(definition, code)!).map((row) => ({
                    value: `${code}:${row.kbn_code}`,
                    label: `${row.kbn_name}（${code === "001" ? "国公立" : "私学"}）${row.del_flg === "1" ? "（無効）" : ""}`
                }))) :
            options(definition.master ?? "").map((row) => ({
                value: row.kbn_code, label: `${row.kbn_name}${row.del_flg === "1" ? "（無効）" : ""}`
            }));
        return [...rows, ...(metadata?.legacyChoices[field] ?? []).filter((row) =>
            (!row.product || !product || row.product === product) &&
            !rows.some((choice) => choice.value === (row.product ? `${row.product}:${row.value}` : row.value))
        ).map((row) => ({
            value: row.product ? `${row.product}:${row.value}` : row.value,
            label: `${row.value}（未対応の既存値）${row.product ? `（${row.product === "001" ? "国公立" : "私学"}）` : ""}`
        }))];
    }
    return (
        <form className="panel" role="search" aria-label={prefix === "edit" ? "編集対象検索" : "カスタマイズ照会検索"}
            onSubmit={(event) => { event.preventDefault(); if (!disabled) onSearch(); }}>
            <h3>検索条件</h3>
            {prefix === "edit" && <p className="note">法人識別子を入力して検索するか、候補から法人を選択してください。候補が複数ある場合は選択画面を表示します。</p>}
            <div className={`filters${prefix === "edit" ? " editFilters" : ""}`}>
                <div><label htmlFor={`${prefix}-product`}>製品区分</label>
                    <select id={`${prefix}-product`} value={conditions.product} onChange={(event) => onChange({
                        ...conditions, product: event.target.value, filters: conditions.filters.map((filter) =>
                            SEARCH_FIELDS.find((field) => field.id === filter.field)?.masterByProduct ?
                                { ...filter, value: "", values: undefined } : filter),
                        ...(event.target.value && event.target.value !== conditions.corporationProduct ?
                            { corporationProduct: "", identifier: "", corporationName: "" } : {})
                    })}>
                        <option value="">すべて</option>
                        {options("001").map((row) => <option key={row.kbn_code} value={row.kbn_code}>{row.kbn_name}</option>)}
                    </select>
                </div>
                <div>
                    <button className="idLink" type="button" disabled={!metadata} onClick={onSelect}>法人識別子 🔍</button>
                    <div className="idWrap">
                        <input aria-label="法人識別子" maxLength={20} value={conditions.identifier}
                            placeholder="識別子を入力（部分一致）" onChange={(event) => onChange({
                                ...conditions, identifier: event.target.value, corporationProduct: "", corporationName: ""
                            })} />
                        <button className="btn secondary" type="button" disabled={!metadata} onClick={onSelect}>選択</button>
                    </div>
                </div>
                <div><label htmlFor={`${prefix}-name`}>法人名</label>
                    <input id={`${prefix}-name`} className="disabled" disabled value={conditions.corporationName} />
                </div>
                {prefix !== "edit" && <div><label htmlFor={`${prefix}-type`}>法人区分</label>
                    <select id={`${prefix}-type`} value={conditions.corporationType}
                        onChange={(event) => onChange({ ...conditions, corporationType: event.target.value })}>
                        <option value="">すべて</option>
                        {options("002").map((row) => <option key={row.kbn_code} value={row.kbn_code}>
                            {row.kbn_name}{row.del_flg === "1" ? "（無効）" : ""}
                        </option>)}
                    </select>
                </div>}
            </div>
            <div className="filterRows">
                {conditions.filters.map((filter, index) => {
                    const definition = availableFields.find((field) => field.id === filter.field);
                    const values = definition ? choices(definition, filter.field) : [];
                    return <div className="filterRow" key={index}>
                        <div><label htmlFor={`${prefix}-field-${index}`}>検索項目 {index + 1}</label>
                            <select id={`${prefix}-field-${index}`} value={filter.field}
                                onChange={(event) => {
                                    const field = availableFields.find((entry) => entry.id === event.target.value);
                                    if (field) updateFilter(index, { field: field.id, value: "",
                                        operator: defaultSearchOperator(field), values: field.id === "head.tanto_kyoten_kbn" ? [] : undefined });
                                }}>
                                {availableFields.map((field) => <option key={field.id} value={field.id}>{field.label}</option>)}
                            </select>
                        </div>
                        <div><label htmlFor={`${prefix}-operator-${index}`}>比較方法 {index + 1}</label>
                            <select id={`${prefix}-operator-${index}`} value={filter.operator ?? (definition && defaultSearchOperator(definition))}
                                onChange={(event) => updateFilter(index, { operator: event.target.value as SearchOperator })}>
                                {definition && searchOperators(definition).map((operator) =>
                                    <option key={operator} value={operator}>{operatorNames[operator]}</option>)}
                            </select>
                        </div>
                        <div><label htmlFor={`${prefix}-value-${index}`}>検索値 {index + 1}</label>
                            {filter.field === "head.tanto_kyoten_kbn" ? <>
                                <select id={`${prefix}-value-${index}`} multiple className="multiSelect"
                                    value={filter.values ?? (filter.value ? [filter.value] : [])}
                                    onChange={(event) => updateFilter(index, { value: "",
                                        values: Array.from(event.target.selectedOptions, (option) => option.value) })}>
                                    {values.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}
                                </select>
                                <p className="sub fieldHint">Ctrlキーで複数選択できます。同一条件内はORです。</p>
                            </> : definition?.master || definition?.masterByProduct ? <select id={`${prefix}-value-${index}`} value={filter.value}
                                onChange={(event) => updateFilter(index, { value: event.target.value })}>
                                <option value="">指定なし</option>
                                {filter.value && !values.some((row) => row.value === filter.value) &&
                                    <option value={filter.value}>{filter.value}（現在の条件）</option>}
                                {values.map((row) => <option key={row.value} value={row.value}>{row.label}</option>)}
                            </select> : <input id={`${prefix}-value-${index}`} value={filter.value} maxLength={1000}
                                type={definition?.kind === "date" ? "date" : "text"}
                                placeholder={["year", "date", "decimal"].includes(definition?.kind ?? "") ? "検索値を入力" : "大文字・小文字、全角・半角を区別しない"}
                                onChange={(event) => updateFilter(index, { value: event.target.value })} />}
                            {["body.ins_date", "body.upd_date"].includes(filter.field) &&
                                <p className="sub fieldHint">登録・更新日時の日付部分を検索します。</p>}
                        </div>
                        <button className="btn danger" type="button" aria-label={`検索条件${index + 1}を削除`}
                            onClick={() => onChange({ ...conditions, filters: conditions.filters.filter((_, i) => i !== index) })}>削除</button>
                    </div>;
                })}
            </div>
            <div className="addFilter"><button className="btn secondary" type="button"
                disabled={conditions.filters.length >= 20} onClick={() => onChange({
                    ...conditions, filters: [...conditions.filters, { field: "body.gyoumu", value: "", operator: "eq" }]
                })}>＋ 検索条件を追加</button></div>
            <p className="sub">追加条件はAND条件です。空欄の条件は適用しません。最大20件。</p>
            <div className="actions">
                <button className="btn secondary" type="button" onClick={() => onChange({ ...INITIAL_SEARCH })}>クリア</button>
                <button className="btn primary" disabled={disabled}>検索</button>
            </div>
        </form>
    );
}
