import { displayValue, fieldEditable, masterType, type FieldDefinition, type FieldValues, type MasterRow } from "../lib/customizations";

export function FieldGrid({ prefix, fields, values, editing, disabled, masters, onChange }: {
    prefix: string; fields: Readonly<Record<string, FieldDefinition>>;
    values: FieldValues; editing: boolean; disabled: boolean;
    masters: MasterRow[]; onChange: (field: string, value: string) => void;
}) {
    return <div className="grid">
        {Object.entries(fields).map(([field, definition]) => {
            const value = values[field] ?? "";
            const editable = editing && fieldEditable(definition, masters);
            const id = `${prefix}-${field}`;
            const wide = definition.kind === "multiline";
            if (!editing) {
                return <div className={`item${wide ? " spanAll" : ""}`} key={field}>
                    <b>{definition.label}</b>
                    <div className="preserveText">{displayValue(values[field], definition, masters, values.product_kbn)}</div>
                </div>;
            }
            const props = {
                id, name: field, value, disabled, required: definition.required,
                onChange: (event: { target: { value: string } }) => onChange(field, event.target.value)
            };
            const type = masterType(definition, values.product_kbn);
            const options = masters.filter((master) => master.kbn_type_code === type);
            return <div key={field} className={`editField${wide ? " spanAll" : ""}`}>
                <label htmlFor={id}>{definition.label} <span className={`fieldBadge ${editable ? "fse" : ""}`}>
                    {editable ? "編集可" : ["ins_date", "ins_user", "upd_date", "upd_user"].includes(field) ? "自動管理" : "読み取り専用"}
                </span></label>
                {!editable ?
                    (wide ? <textarea id={id} value={value} readOnly rows={3} className="disabled" /> :
                        <input id={id} value={displayValue(values[field], definition, masters, values.product_kbn)} readOnly className="disabled" />) :
                    definition.master || definition.masterByProduct ? <select {...props}>
                        <option value="" disabled={definition.required}>未入力</option>
                        {value && !options.some((row) => row.kbn_code === value) &&
                            <option value={value} disabled>{value}（未対応の既存値・現在値）</option>}
                        {options.filter((row) => row.del_flg === "0" || row.kbn_code === value).map((row) =>
                            <option key={row.kbn_code} value={row.kbn_code} disabled={row.del_flg === "1"}>
                                {row.kbn_name}{row.del_flg === "1" ? "（無効・現在値）" : ""}
                            </option>)}
                    </select> : wide ?
                        <textarea {...props} rows={field === "remarks" ? 6 : 3} maxLength={definition.maxLength} /> :
                        <input {...props} maxLength={definition.maxLength} autoComplete="off"
                            type={definition.kind === "decimal" ? "number" : definition.kind === "date" ? "date" : "text"}
                            inputMode={definition.kind === "year" ? "numeric" : definition.kind === "decimal" ? "decimal" : "text"}
                            pattern={definition.kind === "year" ? "[0-9]{4}" : undefined}
                            min={definition.kind === "decimal" ? "0" : undefined}
                            max={definition.kind === "decimal" ? "99999999.99" : undefined}
                            step={definition.kind === "decimal" ? "0.01" : undefined} />}
                {editable && definition.hint && <p className="sub fieldHint">{definition.hint}</p>}
            </div>;
        })}
    </div>;
}
