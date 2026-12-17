import { useState } from "react";
import { displayValue, FIXED_MASTER_TYPES, immutableEditCode, MASTER_FUNCTION_FIELDS,
    type MasterInput, type MasterRow, type Metadata } from "../lib/customizations";
import { errorMessage, requestJson } from "../lib/client-api";
import { Modal } from "./corporation-dialog";
import { StaffMaintenance } from "./staff-maintenance";
import type { SessionUser } from "../lib/staff";

export function MasterMaintenance({ metadata, onMasters, onBusyChange, user, onOwnProfileChanged }: {
    metadata: Metadata; onMasters: (masters: MasterRow[]) => void; onBusyChange: (busy: boolean) => void;
    user: SessionUser; onOwnProfileChanged: () => Promise<void>;
}) {
    const [type, setType] = useState("001");
    const [dialog, setDialog] = useState<{ input: MasterInput; creating: boolean } | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const types = [...new Map(metadata.masters.map((row) => [row.kbn_type_code, row.kbn_type_name])).entries()];
    const reference = type === "corporations";
    const typeName = types.find(([code]) => code === type)?.[1] ?? (reference ? "法人一覧" : "");
    const fixed = FIXED_MASTER_TYPES.some((code) => code === type);
    const legacyField = type === "016" ? "body.function_type" : type === "017" ? "body.gyoumu" :
        type === "018" ? "body.status" : "";
    const legacy = legacyField ? metadata.legacyChoices[legacyField] ?? [] : [];
    function edit(row?: MasterRow) {
        setError(""); setNotice("");
        setDialog({ creating: !row, input: {
            typeCode: type, code: row?.kbn_code ?? "", name: row?.kbn_name ?? "",
            displayOrder: row?.disp_order ?? null, state: row?.del_flg === "1" ? "1" : "0",
            version: row?.version ?? null, functionCodes: MASTER_FUNCTION_FIELDS.map((field) => row?.[field] ?? null)
        } });
    }
    function updateFunction(index: number, value: string) {
        setDialog((current) => current && ({ ...current, input: { ...current.input,
            functionCodes: current.input.functionCodes.map((entry, i) => i === index ? value || null : entry) } }));
    }
    async function save() {
        if (!dialog || busy) return;
        setBusy(true); onBusyChange(true); setError("");
        try {
            const result = await requestJson<{ masters: MasterRow[] }>("/api/masters", {
                method: dialog.creating ? "POST" : "PATCH",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify(dialog.input)
            });
            onMasters(result.masters); setDialog(null); setNotice("Cus一覧DBに保存しました。");
        } catch (failure: unknown) { setError(errorMessage(failure)); }
        finally { setBusy(false); onBusyChange(false); }
    }
    if (user.role !== "admin") return <p className="error" role="alert">マスタメンテナンスは管理者のみ利用できます。</p>;
    return <>
        <div className="note">管理者用画面です。マスタの変更は実DBへ保存されます。</div>
        {notice && <p className="success" role="status">{notice}</p>}
        <div className="masterLayout">
            <div className="panel masterTypes"><h3>マスタ種別</h3>
                {[["staff", "担当者マスタ"], ...types, ["corporations", "法人一覧（参照）"]].map(([code, name]) =>
                    <button className={`masterType${type === code ? " active" : ""}`} type="button" key={code}
                        onClick={() => { setType(code); setNotice(""); }}>{name}</button>)}
            </div>
            <div className="panel">
                {type === "staff" ? <StaffMaintenance onBusyChange={onBusyChange} currentCode={user.tanto_code}
                    onOwnProfileChanged={onOwnProfileChanged} /> : <>
                <div className="head"><h3>{typeName}{reference ? "" : "マスタ"}</h3>
                    <button className="btn primary" type="button" disabled={reference || fixed} onClick={() => edit()}
                        title={reference ? "法人情報の編集画面から更新します。" : fixed ? "製品仕様・DB項目に対応する固定コードです。" : undefined}>＋ 追加</button>
                </div>
                {reference && <p className="sub">登録済み法人の参照一覧です。</p>}
                {fixed && <p className="sub">コードの追加・変更はできません。名称・表示順・状態は編集できます。
                    {type !== "019" && "使用中のコードは無効化できません。"}</p>}
                {type === "019" && <p className="note">機能コード1は0：編集不可、1：編集可です。画面とAPIの両方に適用します。
                    主キー・登録更新情報は常時保護し、有効期間による制御は行いません。機能コード2～5は予備です。</p>}
                <div className="tableWrap masterTable"><table><caption className="sr-only">{typeName}</caption>
                    <thead><tr>{(reference ? ["製品区分", "法人識別子", "法人名", "法人区分"] :
                        ["コード", "名称", "表示順", ...MASTER_FUNCTION_FIELDS.map((_, index) => `機能コード${index + 1}`),
                            "状態", "更新日時", "操作"]).map((label) =>
                        <th key={label}>{label}</th>)}</tr></thead>
                    <tbody>{!reference ? metadata.masters.filter((row) => row.kbn_type_code === type).map((row) =>
                        <tr key={row.kbn_code}><td>{row.kbn_code}</td><td>{row.kbn_name}</td><td>{row.disp_order ?? "－"}</td>
                            {MASTER_FUNCTION_FIELDS.map((field) => <td key={field}>{type === "019" && field === "func_code1" ?
                                row.func_code1 === "1" ? "1：編集可" : "0：編集不可" : row[field] ?? "－"}</td>)}
                            <td><span className={`badge ${row.del_flg === "1" ? "neutral" : ""}`}>{row.del_flg === "0" ? "有効" : "無効"}</span></td>
                            <td>{row.updated_at ? new Date(row.updated_at).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" }) : "履歴なし"}</td>
                            <td><button className="link" type="button" onClick={() => edit(row)}>編集</button></td></tr>) :
                        metadata.corporations.map((row) =>
                            <tr key={`${row.product_kbn}:${row.houzin_id}`}>
                                <td>{displayValue(row.product_kbn, { label: "", master: "001" }, metadata.masters)}</td>
                                <td>{row.houzin_id}</td><td>{row.houzin_name}</td>
                                <td>{displayValue(row.houzin_type_kbn, { label: "", master: "002" }, metadata.masters)}</td>
                            </tr>)}
                    </tbody>
                </table></div>
                {legacy.length > 0 && <details className="legacyValues"><summary>未対応の既存値（{legacy.length}種類・参照のみ）</summary>
                    <p className="sub">原文を保持しています。照会の検索値から選択できます。自動で分類し直していません。</p>
                    <ul>{legacy.map((row) => <li key={row.value}>{row.value}</li>)}</ul>
                </details>}
                </>}
            </div>
        </div>
        {dialog && <Modal title={`${typeName}マスタ${dialog.creating ? "追加" : "編集"}`} busy={busy} onClose={() => setDialog(null)}>
            <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
                <fieldset disabled={busy} className="formFieldset">
                    <div className="field"><label htmlFor="master-code">コード</label>
                        <input id="master-code" data-initial-focus required maxLength={3} minLength={3} pattern="[0-9]{3}"
                            readOnly={!dialog.creating} className={!dialog.creating ? "disabled" : ""}
                            value={dialog.input.code} onChange={(event) => setDialog({ ...dialog, input: { ...dialog.input, code: event.target.value } })} />
                    </div>
                    <div className="field"><label htmlFor="master-name">名称</label><input id="master-name" required maxLength={100}
                        value={dialog.input.name} onChange={(event) => setDialog({ ...dialog, input: { ...dialog.input, name: event.target.value } })} /></div>
                    {MASTER_FUNCTION_FIELDS.map((field, index) => <div className="field" key={field}>
                        <label htmlFor={`master-function-${index}`}>機能コード{index + 1}{type === "019" && index === 0 ? "（編集可否）" : ""}</label>
                        {type === "019" && index === 0 ? <select id={`master-function-${index}`} required
                            disabled={immutableEditCode(dialog.input.code)} value={dialog.input.functionCodes[index] ?? ""}
                            onChange={(event) => updateFunction(index, event.target.value)}>
                            <option value="0">0：編集不可</option><option value="1">1：編集可</option>
                        </select> : <input id={`master-function-${index}`} maxLength={20}
                            value={dialog.input.functionCodes[index] ?? ""} onChange={(event) => updateFunction(index, event.target.value)} />}
                    </div>)}
                    <div className="field"><label htmlFor="master-order">表示順</label><input id="master-order" type="number" min="0" max="99999" step="1"
                        value={dialog.input.displayOrder ?? ""} onChange={(event) => setDialog({ ...dialog, input: { ...dialog.input, displayOrder: event.target.value || null } })} /></div>
                    <div className="field"><label htmlFor="master-state">状態</label><select id="master-state"
                        value={dialog.input.state} onChange={(event) => setDialog({ ...dialog, input: { ...dialog.input, state: event.target.value === "1" ? "1" : "0" } })}>
                        <option value="0">有効</option><option value="1">無効</option></select></div>
                </fieldset>
                {error && <p className="error" role="alert">{error} 入力内容は保持しています。</p>}
                <div className="actions"><button type="button" className="btn secondary" disabled={busy} onClick={() => setDialog(null)}>キャンセル</button>
                    <button className="btn primary" disabled={busy}>{busy ? "保存中…" : "保存"}</button></div>
            </form>
        </Modal>}
    </>;
}
