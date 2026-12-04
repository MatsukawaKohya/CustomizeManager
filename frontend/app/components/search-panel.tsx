import { SEARCH_FIELDS, type Metadata, type SearchConditions } from "../lib/customizations";

export function SearchPanel({ prefix, conditions, metadata, disabled, onChange, onSelect, onSearch }: {
    prefix: string; conditions: SearchConditions; metadata: Metadata | null; disabled: boolean;
    onChange: (value: SearchConditions) => void; onSelect: () => void; onSearch: () => void;
}) {
    function updateFilter(index: number, patch: { field?: string; value?: string }) {
        onChange({ ...conditions, filters: conditions.filters.map((filter, i) => i === index ? { ...filter, ...patch } : filter) });
    }
    const options = (type: string) => metadata?.masters.filter((master) => master.kbn_type_code === type) ?? [];
    return (
        <form className="panel" role="search" aria-label={prefix === "edit" ? "編集対象検索" : "カスタマイズ照会検索"}
            onSubmit={(event) => { event.preventDefault(); if (!disabled) onSearch(); }}>
            <h3>検索条件</h3>
            <div className="filters">
                <div><label htmlFor={`${prefix}-product`}>製品区分</label>
                    <select id={`${prefix}-product`} value={conditions.product} onChange={(event) => onChange({
                        ...conditions, product: event.target.value,
                        ...(event.target.value && event.target.value !== conditions.corporationProduct ?
                            { corporationProduct: "", identifier: "", corporationName: "" } : {})
                    })}>
                        <option value="">すべて</option>
                        {options("0002").map((row) => <option key={row.kbn_code} value={row.kbn_code}>{row.kbn_name}</option>)}
                    </select>
                </div>
                <div>
                    <button className="idLink" type="button" disabled={!metadata} onClick={onSelect}>法人識別子 🔍</button>
                    <div className="idWrap">
                        <input aria-label="選択した法人識別子" readOnly value={conditions.identifier}
                            placeholder="マスタから選択" />
                        <button className="btn secondary" type="button" disabled={!metadata} onClick={onSelect}>選択</button>
                    </div>
                </div>
                <div><label htmlFor={`${prefix}-name`}>法人名</label>
                    <input id={`${prefix}-name`} className="disabled" disabled value={conditions.corporationName} />
                </div>
                <div><label htmlFor={`${prefix}-type`}>法人区分</label>
                    <select id={`${prefix}-type`} value={conditions.corporationType}
                        onChange={(event) => onChange({ ...conditions, corporationType: event.target.value })}>
                        <option value="">すべて</option>
                        {options("0001").map((row) => <option key={row.kbn_code} value={row.kbn_code}>
                            {row.kbn_name}{row.del_flg === "1" ? "（無効）" : ""}
                        </option>)}
                    </select>
                </div>
            </div>
            <div className="filterRows">
                {conditions.filters.map((filter, index) => {
                    const definition = SEARCH_FIELDS.find((field) => field.id === filter.field);
                    return <div className="filterRow" key={index}>
                        <div><label htmlFor={`${prefix}-field-${index}`}>検索項目 {index + 1}</label>
                            <select id={`${prefix}-field-${index}`} value={filter.field}
                                onChange={(event) => updateFilter(index, { field: event.target.value, value: "" })}>
                                {SEARCH_FIELDS.map((field) => <option key={field.id} value={field.id}>{field.label}</option>)}
                            </select>
                        </div>
                        <div><label htmlFor={`${prefix}-value-${index}`}>検索値 {index + 1}</label>
                            {definition?.master ? <select id={`${prefix}-value-${index}`} value={filter.value}
                                onChange={(event) => updateFilter(index, { value: event.target.value })}>
                                <option value="">指定なし</option>
                                {options(definition.master).map((row) => <option key={row.kbn_code} value={row.kbn_code}>
                                    {row.kbn_name}{row.del_flg === "1" ? "（無効）" : ""}
                                </option>)}
                            </select> : <input id={`${prefix}-value-${index}`} value={filter.value} maxLength={1000}
                                type={definition?.kind === "date" ? "date" : "text"}
                                placeholder={["year", "date", "decimal"].includes(definition?.kind ?? "") ? "完全一致" : "部分一致（大文字・小文字、全角・半角を区別しない）"}
                                onChange={(event) => updateFilter(index, { value: event.target.value })} />}
                        </div>
                        <button className="btn danger" type="button" aria-label={`検索条件${index + 1}を削除`}
                            onClick={() => onChange({ ...conditions, filters: conditions.filters.filter((_, i) => i !== index) })}>削除</button>
                    </div>;
                })}
            </div>
            <div className="addFilter"><button className="btn secondary" type="button"
                disabled={conditions.filters.length >= 20} onClick={() => onChange({
                    ...conditions, filters: [...conditions.filters, { field: "body.gyoumu", value: "" }]
                })}>＋ 検索条件を追加</button></div>
            <p className="sub">追加条件はAND条件です。空欄の条件は適用しません。最大20件。</p>
            <div className="actions">
                <button className="btn secondary" type="button" onClick={() => onChange({
                    product: "", corporationProduct: "", identifier: "", corporationName: "", corporationType: "", filters: []
                })}>クリア</button>
                <button className="btn primary" disabled={disabled}>検索</button>
            </div>
        </form>
    );
}
