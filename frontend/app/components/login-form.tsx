import { useState, useSyncExternalStore } from "react";
import { requestJson, errorMessage } from "../lib/client-api";
import type { SessionUser } from "../lib/staff";

const SAVED_ID_KEY = "customize-manager-logon-id";
const SAVED_ID_EVENT = "customize-saved-id-changed";

function savedIdSnapshot(): string {
    try {
        const value = window.localStorage.getItem(SAVED_ID_KEY) ?? "";
        return value === "" || /^[A-Za-z0-9_.@-]{1,30}$/.test(value) ? `ok:${value}` : "invalid";
    } catch { return "unavailable"; }
}

function subscribeSavedId(callback: () => void) {
    window.addEventListener("storage", callback);
    window.addEventListener(SAVED_ID_EVENT, callback);
    return () => {
        window.removeEventListener("storage", callback);
        window.removeEventListener(SAVED_ID_EVENT, callback);
    };
}

export function LoginForm({ checking, message, onAuthenticated }: {
    checking: boolean; message: string; onAuthenticated: (user: SessionUser, notice?: string) => void;
}) {
    const snapshot = useSyncExternalStore(subscribeSavedId, savedIdSnapshot, () => "ok:");
    const savedId = snapshot.startsWith("ok:") ? snapshot.slice(3) : "";
    const [enteredId, setEnteredId] = useState<string | null>(null);
    const [rememberChoice, setRememberChoice] = useState<boolean | null>(null);
    const logonId = enteredId ?? savedId;
    const remember = rememberChoice ?? Boolean(savedId);
    const [password, setPassword] = useState("");
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [microsoftMessage, setMicrosoftMessage] = useState("");
    async function login() {
        if (busy || checking) return;
        setBusy(true); setError(""); setMicrosoftMessage("");
        try {
            const result = await requestJson<{ user: SessionUser }>("/api/auth/login", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ logonId, password })
            });
            setPassword("");
            let storageNotice: string | undefined;
            if (snapshot !== "unavailable") {
                try {
                    if (remember) window.localStorage.setItem(SAVED_ID_KEY, result.user.logon_id);
                    else window.localStorage.removeItem(SAVED_ID_KEY);
                    window.dispatchEvent(new Event(SAVED_ID_EVENT));
                } catch { storageNotice = "ログインしましたが、ブラウザーのログオンID保存設定を変更できませんでした。"; }
            }
            onAuthenticated(result.user, storageNotice);
        } catch (failure: unknown) { setError(errorMessage(failure)); setPassword(""); }
        finally { setBusy(false); }
    }
    async function microsoft() {
        setMicrosoftMessage("");
        try { await requestJson("/api/auth/microsoft"); }
        catch (failure: unknown) { setMicrosoftMessage(errorMessage(failure)); }
    }
    return <section className="login">
        <div className="hero"><h1>GrowOne財務会計<br />カスタマイズ照会システム</h1></div>
        <div className="loginSide"><form className="card loginCard" onSubmit={(event) => { event.preventDefault(); void login(); }}>
            <h2>ログイン</h2>
            <div className="field"><label htmlFor="login-user">ログオンID</label>
                <input id="login-user" autoComplete="username" required maxLength={30} value={logonId}
                    disabled={busy || checking} onChange={(event) => setEnteredId(event.target.value)} /></div>
            <div className="field"><label htmlFor="login-password">パスワード</label>
                <input id="login-password" type="password" autoComplete="current-password" required maxLength={256}
                    value={password} disabled={busy || checking} onChange={(event) => setPassword(event.target.value)} /></div>
            <label className="remember"><input type="checkbox" checked={remember} disabled={busy || checking || snapshot === "unavailable"}
                onChange={(event) => setRememberChoice(event.target.checked)} />ユーザIDを保存する。</label>
            {snapshot === "unavailable" && <p className="sub">このブラウザーではログオンIDの保存を利用できません。ログイン自体は可能です。</p>}
            {snapshot === "invalid" && <p className="note">保存されたログオンIDの形式が不正です。ログオンIDを入力し直してください。</p>}
            <button className="btn primary wide" disabled={busy || checking}>{checking ? "ログイン状態を確認中…" : busy ? "認証中…" : "ログイン"}</button>
            <button className="btn secondary wide microsoftButton" type="button" disabled={busy || checking} onClick={() => void microsoft()}>
                Microsoftアカウントでログイン（準備中）</button>
            {error && <p className="error" role="alert">{error}</p>}
            {message && !error && <p className="note" role="status">{message}</p>}
            {microsoftMessage && <p className="note" role="status">{microsoftMessage}</p>}
            <p className="sub">担当者マスタに登録されたログオンIDでログインします。初期管理者はターミナルから作成してください。</p>
        </form></div>
    </section>;
}
