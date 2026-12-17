import { useEffect, useState } from "react";
import { normalizeSearch } from "../lib/customizations";
import { errorMessage, requestJson } from "../lib/client-api";
import { AUTH_PROVIDER_NAMES, PASSWORD_MIN, PASSWORD_MAX, ROLE_NAMES, type AuthProvider, type StaffRole, type StaffRow } from "../lib/staff";
import { Modal } from "./corporation-dialog";

interface Draft {
    tanto_code: string; logon_id: string; tanto_name: string; tanto_name_kana: string;
    mail_address: string; contact: string; remarks: string; valid_from: string; valid_until: string;
    role: StaffRole; del_flg: "0" | "1"; version: string | null; password: string; passwordConfirm: string;
    auth_provider: AuthProvider;
}
type StaffDialog = { kind: "create" | "edit" | "password"; input: Draft };

function initialDraft(row?: StaffRow): Draft {
    return {
        tanto_code: row?.tanto_code ?? "", logon_id: row?.logon_id ?? "", tanto_name: row?.tanto_name ?? "",
        tanto_name_kana: row?.tanto_name_kana ?? "", mail_address: row?.mail_address ?? "",
        contact: row?.contact ?? "", remarks: row?.remarks ?? "",
        valid_from: row?.valid_from ?? new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" }),
        valid_until: row?.valid_until ?? "", role: row?.role ?? "viewer",
        auth_provider: row?.auth_provider ?? "local",
        del_flg: row?.del_flg ?? "0", version: row?.version ?? null, password: "", passwordConfirm: ""
    };
}

export function StaffMaintenance({ onBusyChange, onOwnProfileChanged, currentCode }: {
    onBusyChange: (busy: boolean) => void; onOwnProfileChanged: () => Promise<void>; currentCode: string;
}) {
    const [staff, setStaff] = useState<StaffRow[]>([]);
    const [loading, setLoading] = useState(true);
    const [reload, setReload] = useState(0);
    const [loadError, setLoadError] = useState("");
    const [search, setSearch] = useState("");
    const [dialog, setDialog] = useState<StaffDialog | null>(null);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");

    useEffect(() => {
        const controller = new AbortController();
        requestJson<{ staff: StaffRow[] }>("/api/staff", { signal: controller.signal })
            .then((data) => { if (!controller.signal.aborted) { setStaff(data.staff); setLoading(false); } })
            .catch((failure: unknown) => { if (!controller.signal.aborted) { setLoadError(errorMessage(failure)); setLoading(false); } });
        return () => controller.abort();
    }, [reload]);

    const rows = staff.filter((row) => normalizeSearch(`${row.tanto_code} ${row.logon_id} ${row.tanto_name} ${row.tanto_name_kana ?? ""}`)
        .includes(normalizeSearch(search)));
    function open(kind: StaffDialog["kind"], row?: StaffRow) { setError(""); setNotice(""); setDialog({ kind, input: initialDraft(row) }); }
    function update<Key extends keyof Draft>(field: Key, value: Draft[Key]) {
        setDialog((current) => current && ({ ...current, input: { ...current.input, [field]: value } }));
    }
    async function saved(row: StaffRow) {
        setStaff((current) => [...current.filter((item) => item.tanto_code !== row.tanto_code), row]
            .sort((a, b) => a.tanto_code.localeCompare(b.tanto_code)));
        setDialog(null); setNotice(`担当者情報を保存しました（担当者コード: ${row.tanto_code}）。`);
        if (row.tanto_code === currentCode) await onOwnProfileChanged();
    }
    async function save() {
        if (!dialog || busy) return;
        setBusy(true); onBusyChange(true); setError("");
        const input = dialog.input;
        const creating = dialog.kind === "create";
        const body = dialog.kind === "password" ? {
            tanto_code: input.tanto_code, version: input.version, password: input.password, passwordConfirm: input.passwordConfirm
        } : {
            tanto_code: input.tanto_code, logon_id: input.logon_id, tanto_name: input.tanto_name,
            tanto_name_kana: input.tanto_name_kana || null, mail_address: input.mail_address || null,
            contact: input.contact || null, remarks: input.remarks || null,
            valid_from: input.valid_from, valid_until: input.valid_until || null,
            role: input.role, del_flg: input.del_flg, version: input.version,
            ...(creating ? { password: input.password, passwordConfirm: input.passwordConfirm } : {})
        };
        try {
            const data = await requestJson<{ staff: StaffRow }>(dialog.kind === "password" ? "/api/staff/password" : "/api/staff", {
                method: creating || dialog.kind === "password" ? "POST" : "PATCH",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
            });
            await saved(data.staff);
        } catch (failure: unknown) { setError(errorMessage(failure)); }
        finally { setBusy(false); onBusyChange(false); }
    }
    async function unlock(row: StaffRow) {
        if (busy) return;
        setBusy(true); onBusyChange(true); setError(""); setNotice("");
        try {
            const data = await requestJson<{ staff: StaffRow }>("/api/staff/unlock", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ tanto_code: row.tanto_code, version: row.version })
            });
            await saved(data.staff);
        } catch (failure: unknown) { setError(errorMessage(failure)); }
        finally { setBusy(false); onBusyChange(false); }
    }
    const field = (name: Exclude<keyof Draft, "role" | "del_flg" | "version" | "auth_provider">, label: string, maximum: number, type = "text", required = false) => dialog &&
        <div className="field" key={name}><label htmlFor={`staff-${name}`}>{label}</label>
            <input id={`staff-${name}`} type={type} required={required} maxLength={maximum}
                minLength={type === "password" ? PASSWORD_MIN : undefined}
                value={dialog.input[name] ?? ""}
                readOnly={(name === "tanto_code" && dialog.kind !== "create") || (name === "logon_id" && dialog.input.auth_provider === "ad")}
                className={(name === "tanto_code" && dialog.kind !== "create") || (name === "logon_id" && dialog.input.auth_provider === "ad") ? "disabled" : ""}
                placeholder={name === "tanto_code" && dialog.kind === "create" ? "未入力で10桁の連番を自動採番" : undefined}
                autoComplete={type === "password" ? "new-password" : "off"}
                pattern={name === "tanto_code" ? "[A-Za-z0-9_\\-]+" : name === "logon_id" ? "[A-Za-z0-9_.@\\-]+" : undefined}
                onChange={(event) => update(name, event.target.value)} /></div>;
    return <>
        <div className="head"><h3>担当者マスタ</h3><button className="btn primary" type="button" disabled={busy || loading}
            onClick={() => open("create")}>＋ 担当者追加</button></div>
        <p className="sub">管理者のみ利用できます。権限・状態・有効期間・ログオンID・パスワードを変更した担当者の既存ログインは無効になります。</p>
        <p className="sub">ADユーザーは初回ログイン時に編集者として自動登録されます。ADのパスワード変更・アカウントロック解除はAD側で行ってください。ここで追加する担当者はローカル認証です。</p>
        <div className="field"><label htmlFor="staff-search">担当者検索</label><input id="staff-search" value={search}
            placeholder="担当者コード・ログオンID・氏名・カナ" onChange={(event) => setSearch(event.target.value)} /></div>
        {notice && <p className="success" role="status">{notice}</p>}
        {loadError && <p className="error" role="alert">{loadError} <button className="btn secondary" type="button" onClick={() => {
            setLoading(true); setLoadError(""); setReload((value) => value + 1);
        }}>再取得</button></p>}
        {error && !dialog && <p className="error" role="alert">{error}</p>}
        <div className="tableWrap staffTable"><table><caption className="sr-only">担当者マスタ一覧</caption>
            <thead><tr>{["担当者コード", "ログオンID", "担当者名", "認証", "権限", "メールアドレス", "有効期間", "状態", "ログイン停止", "更新日時", "操作"]
                .map((label) => <th key={label}>{label}</th>)}</tr></thead>
            <tbody>{rows.map((row) => <tr key={row.tanto_code}>
                <td>{row.tanto_code}</td><td>{row.logon_id}</td><td>{row.tanto_name}</td>
                <td>{AUTH_PROVIDER_NAMES[row.auth_provider]}</td><td>{ROLE_NAMES[row.role]}</td>
                <td>{row.mail_address || "－"}</td><td>{row.valid_from}〜{row.valid_until ?? "期限なし"}</td>
                <td><span className={`badge${row.del_flg === "1" ? " neutral" : ""}`}>{row.del_flg === "0" ? "有効" : "無効"}</span>
                    {row.password_change_required && <div className="sub">初回パスワード変更が必要</div>}</td>
                <td>{row.login_locked ? "停止中" : "通常"}</td>
                <td>{row.upd_date?.replace("T", " ").slice(0, 19) ?? "－"}</td>
                <td><div className="buttonGroup">
                    <button className="link" type="button" disabled={busy} onClick={() => open("edit", row)}>編集</button>
                    {row.auth_provider === "local" && <button className="link" type="button" disabled={busy}
                        onClick={() => open("password", row)}>パスワード再設定</button>}
                    <button className="link" type="button" disabled={busy || row.locked_until === null} onClick={() => void unlock(row)}>停止解除</button>
                </div></td>
            </tr>)}
            {!rows.length && <tr><td colSpan={11}>{loading ? "担当者を読み込み中です…" : loadError ? "担当者を取得できませんでした。" : "該当する担当者はありません。"}</td></tr>}
            </tbody>
        </table></div>
        {dialog && <Modal title={dialog.kind === "password" ? "担当者パスワード再設定" : dialog.kind === "create" ? "担当者追加" : "担当者編集"}
            busy={busy} onClose={() => setDialog(null)}>
            <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
                <fieldset className="formFieldset" disabled={busy}>
                    <div className="grid staffForm">
                        {field("tanto_code", dialog.kind === "create" ? "担当者コード（未入力で自動採番）" : "担当者コード",
                            10, "text", dialog.kind !== "create")}
                        {dialog.kind !== "password" && <>
                            {field("logon_id", "ログオンID", 30, "text", true)}
                            {field("tanto_name", "担当者名", 100, "text", true)}
                            {field("tanto_name_kana", "担当者名（カナ）", 100)}
                            {field("mail_address", "メールアドレス", 254, "email")}
                            {field("contact", "連絡先", 200)}
                            {field("valid_from", "有効期間開始日", 10, "date", true)}
                            {field("valid_until", "有効期間終了日", 10, "date")}
                            <div className="field"><label htmlFor="staff-role">権限</label><select id="staff-role" value={dialog.input.role}
                                onChange={(event) => {
                                    const value = event.target.value;
                                    if (value === "admin" || value === "editor" || value === "viewer") update("role", value);
                                    else setError("権限の選択値が不正です。");
                                }}>
                                <option value="admin">管理者</option><option value="editor">編集者</option><option value="viewer">閲覧者</option>
                            </select></div>
                            <div className="field"><label htmlFor="staff-del_flg">状態</label><select id="staff-del_flg" value={dialog.input.del_flg}
                                onChange={(event) => {
                                    const value = event.target.value;
                                    if (value === "0" || value === "1") update("del_flg", value);
                                    else setError("状態の選択値が不正です。");
                                }}>
                                <option value="0">有効</option><option value="1">無効</option></select></div>
                            <div className="field spanAll"><label htmlFor="staff-remarks">備考</label><textarea id="staff-remarks"
                                maxLength={1000} rows={3} value={dialog.input.remarks} onChange={(event) => update("remarks", event.target.value)} /></div>
                        </>}
                    </div>
                    {dialog.kind !== "edit" && <>
                        <p className="sub">{PASSWORD_MIN}〜{PASSWORD_MAX}文字。初回ログイン時に本人が変更します。パスワードの表示・復元はできません。</p>
                        {field("password", dialog.kind === "create" ? "初期パスワード" : "新しい初期パスワード", 256, "password", true)}
                        {field("passwordConfirm", "パスワード（確認）", 256, "password", true)}
                    </>}
                </fieldset>
                {error && <p className="error" role="alert">{error} 入力内容は保持しています。</p>}
                <div className="actions"><button className="btn secondary" type="button" disabled={busy} onClick={() => setDialog(null)}>キャンセル</button>
                    <button className="btn primary" disabled={busy}>{busy ? "保存中…" : "保存"}</button></div>
            </form>
        </Modal>}
    </>;
}
