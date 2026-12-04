import { useState } from "react";
import { errorMessage, requestJson } from "../lib/client-api";
import { PASSWORD_MIN, PASSWORD_MAX } from "../lib/staff";

export function PasswordChangeForm({ onComplete, onBusyChange }: {
    onComplete: () => void; onBusyChange: (busy: boolean) => void;
}) {
    const [currentPassword, setCurrentPassword] = useState("");
    const [password, setPassword] = useState("");
    const [confirm, setConfirm] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    async function save() {
        if (busy) return;
        setBusy(true); onBusyChange(true); setError("");
        try {
            await requestJson("/api/auth/password", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ currentPassword, password, passwordConfirm: confirm })
            });
            setCurrentPassword(""); setPassword(""); setConfirm("");
            onComplete();
        } catch (failure: unknown) { setError(errorMessage(failure)); }
        finally { setBusy(false); onBusyChange(false); }
    }
    return <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
        <p className="sub">新しいパスワードは{PASSWORD_MIN}〜{PASSWORD_MAX}文字。変更後は全てのログインが無効になるため、再ログインしてください。</p>
        <div className="field"><label htmlFor="current-password">現在のパスワード</label>
            <input id="current-password" type="password" required maxLength={256} autoComplete="current-password"
                disabled={busy} value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} /></div>
        <div className="field"><label htmlFor="new-password">新しいパスワード</label>
            <input id="new-password" type="password" required minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX * 2} autoComplete="new-password"
                disabled={busy} value={password} onChange={(event) => setPassword(event.target.value)} /></div>
        <div className="field"><label htmlFor="confirm-password">新しいパスワード（確認）</label>
            <input id="confirm-password" type="password" required minLength={PASSWORD_MIN} maxLength={PASSWORD_MAX * 2} autoComplete="new-password"
                disabled={busy} value={confirm} onChange={(event) => setConfirm(event.target.value)} /></div>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="actions"><button className="btn primary" disabled={busy}>{busy ? "変更中…" : "パスワードを変更"}</button></div>
    </form>;
}
