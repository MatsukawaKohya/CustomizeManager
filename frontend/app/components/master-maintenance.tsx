import { useState } from "react";
import { displayValue, type MasterInput, type MasterRow, type Metadata } from "../lib/customizations";
import { errorMessage, requestJson } from "../lib/client-api";
import { Modal } from "./corporation-dialog";
import { StaffMaintenance } from "./staff-maintenance";
import type { SessionUser } from "../lib/staff";

export function MasterMaintenance({ metadata, onMasters, onBusyChange, user, onOwnProfileChanged }: {
    metadata: Metadata; onMasters: (masters: MasterRow[]) => void; onBusyChange: (busy: boolean) => void;
    user: SessionUser; onOwnProfileChanged: () => Promise<void>;
}) {
    const [type, setType] = useState("0002");
    const [dialog, setDialog] = useState<{ input: MasterInput; creating: boolean } | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const types = [...new Map(metadata.masters.map((row) => [row.kbn_type_code, row.kbn_type_name])).entries()];
    const imported = type.startsWith("imported:");
    const typeName = types.find(([code]) => code === type)?.[1] ??
        ({ "imported:function_type": "機能種別", "imported:status": "ステータス", "imported:corporations": "法人識別子" }[type] ?? "");
    const fixed = ["0002", "0011", "0012", "0014"].includes(type);
    function edit(row?: MasterRow) {
        setError(""); setNotice("");
        setDialog({ creating: !row, input: {
            typeCode: type, code: row?.kbn_code ?? "", name: row?.kbn_name ?? "",
            displayOrder: row?.disp_order ?? null, state: row?.del_flg === "1" ? "1" : "0",
            version: row?.version ?? null
        } });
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
    return <>
        <div className="note">管理者用画面です。マスタの変更は実DBへ保存されます。</div>
        {notice && <p className="success" role="status">{notice}</p>}
        <div className="masterLayout">
            <div className="panel masterTypes"><h3>マスタ種別</h3>
                {[["staff", "担当者マスタ"], ...types, ["imported:function_type", "機能種別（取込値）"], ["imported:status", "ステータス（取込値）"],
                    ["imported:corporations", "法人識別子（取込値）"]].map(([code, name]) =>
                    <button className={`masterType${type === code ? " active" : ""}`} type="button" key={code}
                        onClick={() => { setType(code); setNotice(""); }}>{name}</button>)}
            </div>
            <div className="panel">
                {type === "staff" ? <StaffMaintenance onBusyChange={onBusyChange} currentCode={user.tanto_code}
                    onOwnProfileChanged={onOwnProfileChanged} /> : <>
                <div className="head"><h3>{typeName}{imported ? "一覧" : "マスタ"}</h3>
                    <button className="btn primary" type="button" disabled={imported || fixed} onClick={() => edit()}
                        title={imported ? "取込元で管理する値は変更できません。" : fixed ? "製品仕様・DB制約に対応する固定コードです。" : undefined}>＋ 追加</button>
                </div>
                {imported && <p className="sub">カスタマイズ一覧から取り込んだ値のため、参照のみです。</p>}
                {fixed && <p className="sub">コードの追加・変更はできません。名称・表示順・状態は編集できます。使用中のコードは無効化できません。</p>}
                <div className="tableWrap masterTable"><table><caption className="sr-only">{typeName}</caption>
                    <thead><tr>{(type === "imported:corporations" ? ["製品区分", "法人識別子", "法人名", "法人区分"] :
                        imported ? ["名称"] : ["コード", "名称", "表示順", "状態", "更新日時", "操作"]).map((label) =>
                        <th key={label}>{label}</th>)}</tr></thead>
                    <tbody>{!imported ? metadata.masters.filter((row) => row.kbn_type_code === type).map((row) =>
                        <tr key={row.kbn_code}><td>{row.kbn_code}</td><td>{row.kbn_name}</td><td>{row.disp_order ?? "－"}</td>
                            <td><span className={`badge ${row.del_flg === "1" ? "neutral" : ""}`}>{row.del_flg === "0" ? "有効" : "無効"}</span></td>
                            <td>{row.updated_at ? new Date(row.updated_at).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" }) : "履歴なし"}</td>
                            <td><button className="link" type="button" onClick={() => edit(row)}>編集</button></td></tr>) :
                        type === "imported:corporations" ? metadata.corporations.map((row) =>
                            <tr key={`${row.product_kbn}:${row.houzin_id}`}>
                                <td>{displayValue(row.product_kbn, { label: "", master: "0002" }, metadata.masters)}</td>
                                <td>{row.houzin_id}</td><td>{row.houzin_name}</td>
                                <td>{displayValue(row.houzin_type_kbn, { label: "", master: "0001" }, metadata.masters)}</td>
                            </tr>) :
                            (type === "imported:function_type" ? metadata.importedChoices.function_type : metadata.importedChoices.status).map((value) =>
                                <tr key={value}><td>{value}</td></tr>)}
                    </tbody>
                </table></div>
                </>}
            </div>
        </div>
        {dialog && <Modal title={`${typeName}マスタ${dialog.creating ? "追加" : "編集"}`} busy={busy} onClose={() => setDialog(null)}>
            <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
                <fieldset disabled={busy} className="formFieldset">
                    <div className="field"><label htmlFor="master-code">コード</label>
                        <input id="master-code" data-initial-focus required maxLength={20} pattern={"[A-Za-z0-9_\\-]+"}
                            readOnly={!dialog.creating} className={!dialog.creating ? "disabled" : ""}
                            value={dialog.input.code} onChange={(event) => setDialog({ ...dialog, input: { ...dialog.input, code: event.target.value } })} />
                    </div>
                    <div className="field"><label htmlFor="master-name">名称</label><input id="master-name" required maxLength={100}
                        value={dialog.input.name} onChange={(event) => setDialog({ ...dialog, input: { ...dialog.input, name: event.target.value } })} /></div>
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
