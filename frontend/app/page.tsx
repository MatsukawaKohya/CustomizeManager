"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CorporationPicker, Modal } from "./components/corporation-dialog";
import { CorporationTable } from "./components/corporation-table";
import { SearchPanel } from "./components/search-panel";
import { FieldGrid } from "./components/customization-form";
import { MasterMaintenance } from "./components/master-maintenance";
import { LoginForm } from "./components/login-form";
import { PasswordChangeForm } from "./components/password-change-form";
import { canEdit, ROLE_NAMES, type SessionUser } from "./lib/staff";
import {
    BODY_FIELDS, HEADER_FIELDS, INITIAL_SEARCH,
    type FieldValues, type HistoryRow, type Metadata,
    type RecordDetail, type RecordKey, type SearchConditions,
    type SearchResult, type SearchRow
} from "./lib/customizations";
import { errorMessage, requestJson, SESSION_INVALID_EVENT } from "./lib/client-api";

type Page = "home" | "editSearch" | "inquiry" | "searchResults" | "detail" | "editDetail" | "history" | "master";
const TITLES: Record<Page, string> = {
    home: "メニュー", editSearch: "編集対象検索", inquiry: "カスタマイズ照会",
    searchResults: "検索結果", detail: "照会詳細", editDetail: "編集詳細",
    history: "更新履歴詳細", master: "マスタメンテナンス"
};
const NAVIGATION = [
    { page: "home", icon: "⌂", label: "メニュー" },
    { page: "editSearch", icon: "✎", label: "編集" },
    { page: "inquiry", icon: "⌕", label: "照会" },
    { page: "master", icon: "⚙", label: "マスタメンテナンス" }
] as const;

function recordParams(key: RecordKey) {
    const params = new URLSearchParams({ product: key.product, identifier: key.identifier });
    if (key.bodyId) params.set("bodyId", key.bodyId);
    return params;
}

function changes(original: FieldValues, draft: FieldValues, fields: typeof HEADER_FIELDS): FieldValues {
    return Object.fromEntries(Object.entries(draft).filter(([field, value]) => {
        if (!fields[field]?.editable) return false;
        const next = value?.trim() ? value : null;
        const previous = original[field] ?? null;
        if (fields[field].kind === "decimal" && next !== null && previous !== null &&
            Number.isFinite(Number(next))) return Number(next) !== Number(previous);
        return next !== previous;
    }).map(([field, value]) => [field, value?.trim() ? value : null]));
}

export default function Home() {
    const [user, setUser] = useState<SessionUser | null>(null);
    const [checkingSession, setCheckingSession] = useState(true);
    const [authMessage, setAuthMessage] = useState("");
    const [passwordDialog, setPasswordDialog] = useState(false);
    const [page, setPage] = useState<Page>("home");
    const [metadata, setMetadata] = useState<Metadata | null>(null);
    const [metadataError, setMetadataError] = useState("");
    const [metadataRefresh, setMetadataRefresh] = useState(0);
    const [editConditions, setEditConditions] = useState<SearchConditions>(INITIAL_SEARCH);
    const [viewConditions, setViewConditions] = useState<SearchConditions>(INITIAL_SEARCH);
    const [picker, setPicker] = useState<"edit" | "view" | null>(null);
    const [mode, setMode] = useState<"edit" | "view">("view");
    const [applied, setApplied] = useState<SearchConditions>(INITIAL_SEARCH);
    const [results, setResults] = useState<SearchResult | null>(null);
    const [searchBusy, setSearchBusy] = useState(false);
    const [record, setRecord] = useState<RecordDetail | null>(null);
    const [draftHeader, setDraftHeader] = useState<FieldValues>({});
    const [draftBody, setDraftBody] = useState<FieldValues>({});
    const [tab, setTab] = useState<"head" | "body">("head");
    const [detailBusy, setDetailBusy] = useState(false);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState("");
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [history, setHistory] = useState<HistoryRow[]>([]);
    const [historyBusy, setHistoryBusy] = useState(false);
    const [historyError, setHistoryError] = useState("");
    const [historyReturn, setHistoryReturn] = useState<"detail" | "editDetail">("detail");
    const requestController = useRef<AbortController | null>(null);
    const headingRef = useRef<HTMLHeadingElement>(null);
    const headerChanges = record ? changes(record.header, draftHeader, HEADER_FIELDS) : {};
    const bodyChanges = record?.body ? changes(record.body, draftBody, BODY_FIELDS) : {};
    const dirty = Object.keys(headerChanges).length + Object.keys(bodyChanges).length > 0;
    const editing = page === "editDetail" && user !== null && canEdit(user);

    const clearLogin = useCallback((message: string) => {
        requestController.current?.abort();
        setUser(null); setCheckingSession(false); setAuthMessage(message); setPage("home");
        setMetadata(null); setMetadataError(""); setRecord(null); setResults(null);
        setDraftHeader({}); setDraftBody({}); setEditConditions(INITIAL_SEARCH); setViewConditions(INITIAL_SEARCH);
        setHistory([]); setPicker(null); setPasswordDialog(false); setError(""); setSaveError(""); setNotice("");
        setSearchBusy(false); setDetailBusy(false); setHistoryBusy(false); setSaving(false);
    }, []);

    useEffect(() => {
        const controller = new AbortController();
        requestJson<{ user: SessionUser | null }>("/api/auth/session", { signal: controller.signal })
            .then((data) => { if (!controller.signal.aborted) { setUser(data.user); setCheckingSession(false); } })
            .catch((failure: unknown) => { if (!controller.signal.aborted) { setAuthMessage(errorMessage(failure)); setCheckingSession(false); } });
        const expired = () => clearLogin("ログイン状態が無効または期限切れです。未保存の変更は破棄しました。再ログインしてください。");
        window.addEventListener(SESSION_INVALID_EVENT, expired);
        return () => { controller.abort(); window.removeEventListener(SESSION_INVALID_EVENT, expired); };
    }, [clearLogin]);

    useEffect(() => {
        if (!user || user.password_change_required) return;
        const controller = new AbortController();
        requestJson<Metadata>("/api/metadata", { signal: controller.signal })
            .then((data) => { if (!controller.signal.aborted) { setMetadata(data); setMetadataError(""); } })
            .catch((failure: unknown) => { if (!controller.signal.aborted) setMetadataError(errorMessage(failure)); });
        return () => controller.abort();
    }, [user, metadataRefresh]);

    useEffect(() => {
        if (!user?.session_expires_at) return;
        const remaining = Date.parse(user.session_expires_at) - Date.now();
        const message = Number.isFinite(remaining) ?
            "ログインの有効期限が切れました。未保存の変更は破棄しました。再ログインしてください。" :
            "ログインの期限情報が不正です。再ログインしてください。";
        const timeout = window.setTimeout(() => clearLogin(message), Number.isFinite(remaining) ? Math.max(0, remaining) : 0);
        return () => window.clearTimeout(timeout);
    }, [user?.session_expires_at, clearLogin]);

    useEffect(() => () => requestController.current?.abort(), []);

    useEffect(() => {
        if (!dirty && !saving) return;
        const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); };
        window.addEventListener("beforeunload", beforeUnload);
        return () => window.removeEventListener("beforeunload", beforeUnload);
    }, [dirty, saving]);

    useEffect(() => { headingRef.current?.focus(); }, [page]);

    useEffect(() => {
        if (!notice) return;
        const timer = window.setTimeout(() => setNotice(""), 6000);
        return () => window.clearTimeout(timer);
    }, [notice]);

    function discardAllowed(): boolean {
        if (saving) return false;
        if (dirty && !window.confirm("保存していない変更があります。変更を破棄して移動しますか？")) return false;
        if (record) { setDraftHeader({ ...record.header }); setDraftBody({ ...record.body }); }
        setSaveError("");
        return true;
    }

    function navigate(next: Page) {
        if (!user || (next === "editSearch" && !canEdit(user)) || (next === "master" && user.role !== "admin")) {
            setError("この画面を利用する権限がありません。");
            return;
        }
        if (!discardAllowed()) return;
        requestController.current?.abort();
        setSearchBusy(false); setDetailBusy(false); setHistoryBusy(false); setError("");
        setPage(next);
    }

    async function runSearch(conditions: SearchConditions, selectedMode: "edit" | "view", pageNumber = 1) {
        if (!user || (selectedMode === "edit" && !canEdit(user))) { setError("編集対象検索を利用する権限がありません。"); return; }
        requestController.current?.abort();
        const controller = new AbortController();
        requestController.current = controller;
        setApplied(conditions); setMode(selectedMode); setPage("searchResults");
        setSearchBusy(true); setError(""); setResults(null);
        const params = new URLSearchParams({
            product: conditions.product, corporationProduct: conditions.corporationProduct,
            identifier: conditions.identifier, corporationType: conditions.corporationType,
            filters: JSON.stringify(conditions.filters), page: String(pageNumber), pageSize: "50"
        });
        try {
            const data = await requestJson<SearchResult>(`/api/corporations?${params}`, { signal: controller.signal });
            if (!controller.signal.aborted) setResults(data);
        } catch (failure: unknown) { if (!controller.signal.aborted) setError(errorMessage(failure)); }
        finally { if (!controller.signal.aborted) setSearchBusy(false); }
    }

    async function openRecord(row: SearchRow) {
        requestController.current?.abort();
        const controller = new AbortController();
        requestController.current = controller;
        setDetailBusy(true); setError(""); setSaveError(""); setNotice("");
        const key: RecordKey = { product: row.product_kbn, identifier: row.houzin_id, bodyId: row.body_id };
        const params = recordParams(key); params.set("detail", "1");
        try {
            const data = await requestJson<{ record: RecordDetail }>(`/api/corporations?${params}`, { signal: controller.signal });
            if (!controller.signal.aborted) {
                setRecord(data.record); setDraftHeader({ ...data.record.header }); setDraftBody({ ...data.record.body });
                setTab("head"); setPage(mode === "edit" ? "editDetail" : "detail");
            }
        } catch (failure: unknown) { if (!controller.signal.aborted) setError(errorMessage(failure)); }
        finally { if (!controller.signal.aborted) setDetailBusy(false); }
    }

    async function saveRecord() {
        if (!record || saving) return;
        if (!user || !canEdit(user)) { setSaveError("編集する権限がありません。"); return; }
        setSaving(true); setSaveError(""); setNotice("");
        try {
            const result = await requestJson<{ record: RecordDetail; changes: number }>("/api/corporations", {
                method: "PATCH", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    product: record.product, identifier: record.identifier, bodyId: record.bodyId,
                    headerVersion: record.headerVersion, bodyVersion: record.bodyVersion,
                    header: headerChanges, body: bodyChanges
                })
            });
            setRecord(result.record); setDraftHeader({ ...result.record.header }); setDraftBody({ ...result.record.body });
            setMetadata((current) => current && ({ ...current, corporations: current.corporations.map((corporation) =>
                corporation.product_kbn === result.record.product && corporation.houzin_id === result.record.identifier ?
                    { ...corporation, houzin_type_kbn: result.record.header.houzin_type_kbn } : corporation) }));
            setNotice(result.changes ? `${result.changes}項目をCus一覧DBに保存しました。更新履歴にも反映しました。` : "変更はありません。");
        } catch (failure: unknown) { setSaveError(errorMessage(failure)); }
        finally { setSaving(false); }
    }

    async function showHistory() {
        if (!record || saving) return;
        requestController.current?.abort();
        const controller = new AbortController();
        requestController.current = controller;
        if (page !== "history") setHistoryReturn(editing ? "editDetail" : "detail");
        setPage("history"); setHistoryBusy(true); setHistoryError(""); setHistory([]);
        try {
            const data = await requestJson<{ history: HistoryRow[] }>(`/api/history?${recordParams(record)}`, { signal: controller.signal });
            if (!controller.signal.aborted) setHistory(data.history);
        } catch (failure: unknown) { if (!controller.signal.aborted) setHistoryError(errorMessage(failure)); }
        finally { if (!controller.signal.aborted) setHistoryBusy(false); }
    }

    function backToResults() {
        if (discardAllowed()) void runSearch(applied, mode, results?.page ?? 1);
    }

    function activeNavigation(): Page {
        if (page === "editDetail" || (page === "history" && historyReturn === "editDetail")) return "editSearch";
        if (["detail", "searchResults", "history"].includes(page)) return mode === "edit" ? "editSearch" : "inquiry";
        return page;
    }

    async function logout() {
        if (!discardAllowed()) return;
        setSaving(true); setError("");
        try {
            await requestJson("/api/auth/logout", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
            clearLogin("ログアウトしました。");
        } catch (failure: unknown) { setError(errorMessage(failure)); }
        finally { setSaving(false); }
    }

    async function refreshOwnProfile() {
        try {
            const data = await requestJson<{ user: SessionUser | null }>("/api/auth/session");
            if (data.user) setUser(data.user);
            else clearLogin("担当者情報の変更によりログインが無効になりました。再ログインしてください。");
        } catch (failure: unknown) { setError(`担当者情報は保存済みですが、ログイン状態を再確認できませんでした。${errorMessage(failure)}`); }
    }

    const passwordChanged = () => clearLogin("パスワードを変更しました。新しいパスワードで再ログインしてください。");

    if (!user) return <LoginForm checking={checkingSession} message={authMessage} onAuthenticated={(authenticated, storageNotice) => {
        setUser(authenticated); setAuthMessage(""); setPage("home"); setMetadataError(""); setNotice(storageNotice ?? "");
    }} />;

    if (user.password_change_required) return <section className="login">
            <div className="hero"><h1>財務会計システム<br />カスタマイズ照会システム</h1></div>
            <div className="loginSide"><div className="card loginCard">
                <h2>初期パスワード変更</h2>
                <p className="note">{user.tanto_name}さん、初期パスワードを変更してから利用してください。</p>
                <PasswordChangeForm onComplete={passwordChanged} onBusyChange={setSaving} />
                <button className="btn secondary wide" type="button" disabled={saving} onClick={() => void logout()}>ログアウト</button>
                {error && <p className="error" role="alert">{error}</p>}
            </div></div>
        </section>;

    return <section className="shell">
        <a className="skipLink" href="#main-content">本文へ移動</a>
        <aside className="side">
            <div className="brand">カスタマイズ照会システム</div>
            <nav aria-label="メインメニュー">{NAVIGATION.map((item) =>
                <button key={item.page} type="button" className={`nav${activeNavigation() === item.page ? " active" : ""}`}
                    aria-current={activeNavigation() === item.page ? "page" : undefined}
                    disabled={saving || (item.page === "editSearch" && !canEdit(user)) || (item.page === "master" && user.role !== "admin")}
                    onClick={() => navigate(item.page)}><span aria-hidden="true">{item.icon} </span>{item.label}</button>)}</nav>
            <button type="button" className="nav logout" disabled={saving} onClick={() => void logout()}>↪ ログアウト</button>
        </aside>
        <main id="main-content">
            <header className="top"><span>{TITLES[page]}</span><div className="authUser sub">
                <span className="authUserName" title={`${user.tanto_name} (${user.tanto_code})`}>{user.tanto_name} ({user.tanto_code})</span>
                <span className="badge neutral">{ROLE_NAMES[user.role]}</span>
                <button className="btn secondary compactButton" type="button" disabled={saving}
                    onClick={() => setPasswordDialog(true)}>パスワード変更</button>
            </div></header>
            <div className="content">
                {!metadata && !metadataError && <p className="sub" role="status">Cus一覧DBから選択肢を読み込み中です…</p>}
                {metadataError && <div className="error" role="alert">{metadataError}
                    <button className="btn secondary" type="button" onClick={() => { setMetadataError(""); setMetadataRefresh((value) => value + 1); }}>再取得</button>
                </div>}
                {error && <div className="error" role="alert">{error}
                    {page === "searchResults" && <button className="btn secondary" type="button"
                        onClick={() => void runSearch(applied, mode)}>再取得</button>}
                </div>}
                {detailBusy && <p className="sub" role="status">詳細を読み込み中です…</p>}

                {page === "home" && <>
                    <div className="head"><div><h2 ref={headingRef} tabIndex={-1}>メニュー</h2>
                        <p className="sub">法人別の環境情報とカスタマイズ履歴を確認します。</p></div></div>
                    <div className="cards">
                        <button className="card menu" type="button" disabled={!canEdit(user)} onClick={() => navigate("editSearch")}><b>編集</b>編集対象を検索し、登録・更新</button>
                        <button className="card menu" type="button" onClick={() => navigate("inquiry")}><b>照会</b>法人・カスタマイズを検索、確認</button>
                        <button className="card menu" type="button" disabled={user.role !== "admin"} onClick={() => navigate("master")}><b>マスタメンテナンス</b>管理者のみ利用可能</button>
                    </div>
                    <p className="sub modeNotice">担当者マスタの権限で操作範囲を制限しています。取込項目はすべての利用者で読み取り専用です。</p>
                    <div className="sync">データ同期日：{metadata?.latestRegistration?.slice(0, 10).replaceAll("-", ".") ?? "未確認"}
                        <div>最新のデータ登録日時から表示（同期履歴は未管理）</div>
                        {metadata && <div>法人 {metadata.headerCount}件 ／ カスタマイズ {metadata.bodyCount.toLocaleString("ja-JP")}件</div>}
                    </div>
                </>}

                {(page === "editSearch" || page === "inquiry") && <>
                    <div className="head"><div><h2 ref={headingRef} tabIndex={-1}>{TITLES[page]}</h2>
                        <p className="sub">条件を指定し、次画面で検索結果を確認します。</p></div>
                        {page === "editSearch" && <button className="btn primary" type="button" disabled
                            title="法人・明細の追加は取込で管理します。" aria-describedby="new-registration-note">＋ 新規登録</button>}
                    </div>
                    {page === "editSearch" && <p className="sub" id="new-registration-note">今回は既存データのFSEメンテナンス項目のみ更新できます。新規登録・複製・削除は対象外です。</p>}
                    <SearchPanel prefix={page === "editSearch" ? "edit" : "view"}
                        conditions={page === "editSearch" ? editConditions : viewConditions}
                        metadata={metadata} disabled={!metadata}
                        onChange={page === "editSearch" ? setEditConditions : setViewConditions}
                        onSelect={() => setPicker(page === "editSearch" ? "edit" : "view")}
                        onSearch={() => void runSearch(page === "editSearch" ? editConditions : viewConditions, page === "editSearch" ? "edit" : "view")} />
                </>}

                {page === "searchResults" && <>
                    <div className="head"><div><h2 ref={headingRef} tabIndex={-1}>
                        {mode === "edit" ? "編集対象検索結果" : "検索結果／カスタマイズ一覧"}</h2>
                        <p className="sub">{mode === "edit" ? "編集" : "照会"}するデータを選択してください。</p></div>
                        <button className="btn secondary" type="button" onClick={() => navigate(mode === "edit" ? "editSearch" : "inquiry")}>検索条件へ戻る</button>
                    </div>
                    <CorporationTable result={results} mode={mode} busy={searchBusy || detailBusy} failed={Boolean(error) && !results}
                        masters={metadata?.masters ?? []}
                        onOpen={(row) => void openRecord(row)} onPage={(value) => void runSearch(applied, mode, value)} />
                </>}

                {(page === "detail" || page === "editDetail") && record && <>
                    <div className="head"><div><h2 ref={headingRef} tabIndex={-1}>{TITLES[page]}</h2>
                        <p className="sub">{record.identifier} {record.header.houzin_name}
                            {record.body && ` ／ ${record.body.fiscal_year}年度　項番 ${record.body.customize_no}`}</p></div>
                        <div className="stackActions">
                            <button className="btn secondary" type="button" disabled={saving} onClick={backToResults}>検索結果へ戻る</button>
                            <button className="btn secondary" type="button" disabled={saving} onClick={() => void showHistory()}>更新履歴</button>
                            {!editing && canEdit(user) && <button className="btn primary" type="button" onClick={() => { setSaveError(""); setPage("editDetail"); }}>編集</button>}
                        </div>
                    </div>
                    {editing && <p className="note">FSEメンテナンス項目のみ編集できます。カスタマイズ一覧の取込項目と登録・更新情報は読み取り専用です。</p>}
                    <div className="tabs" role="tablist" aria-label="詳細の切り替え">
                        <button className={`tab${tab === "head" ? " on" : ""}`} type="button" role="tab" id="head-tab"
                            aria-selected={tab === "head"} aria-controls="head-panel" onClick={() => setTab("head")}>法人/環境情報</button>
                        <button className={`tab${tab === "body" ? " on" : ""}`} type="button" role="tab" id="body-tab"
                            aria-selected={tab === "body"} aria-controls="body-panel" onClick={() => setTab("body")}>カスタマイズ詳細</button>
                    </div>
                    <form noValidate onSubmit={(event) => {
                        event.preventDefault();
                        const invalid = event.currentTarget.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>("input:invalid, select:invalid, textarea:invalid");
                        if (invalid) {
                            setTab(invalid.id.startsWith("head-") ? "head" : "body");
                            setSaveError("入力形式を確認してください。");
                            window.requestAnimationFrame(() => { invalid.focus(); invalid.reportValidity(); });
                            return;
                        }
                        void saveRecord();
                    }}>
                        <div id="head-panel" role="tabpanel" aria-labelledby="head-tab" className="panel" hidden={tab !== "head"}>
                            <FieldGrid prefix="head" fields={HEADER_FIELDS} values={editing ? draftHeader : record.header}
                                editing={editing} disabled={saving} masters={metadata?.masters ?? []}
                                onChange={(field, value) => setDraftHeader((current) => ({ ...current, [field]: value }))} />
                        </div>
                        <div id="body-panel" role="tabpanel" aria-labelledby="body-tab" className="panel" hidden={tab !== "body"}>
                            {record.body ? <FieldGrid prefix="body" fields={BODY_FIELDS} values={editing ? draftBody : record.body}
                                editing={editing} disabled={saving} masters={metadata?.masters ?? []}
                                onChange={(field, value) => setDraftBody((current) => ({ ...current, [field]: value }))} /> :
                                <p className="sub">この法人にはカスタマイズ明細がありません。法人/環境情報のみ確認・編集できます。</p>}
                        </div>
                        {saveError && <div className="error" role="alert">{saveError} 入力内容は保持しています。</div>}
                        {editing && <div className="actions">
                            <span className="sub">{dirty ? "未保存の変更があります。" : "変更はありません。"}</span>
                            <button className="btn secondary" type="button" disabled={saving} onClick={() => {
                                if (discardAllowed()) setPage("detail");
                            }}>キャンセル</button>
                            <button className="btn primary" disabled={saving}>{saving ? "保存中…" : "保存"}</button>
                        </div>}
                    </form>
                </>}

                {page === "history" && <>
                    <div className="head"><div><h2 ref={headingRef} tabIndex={-1}>更新履歴詳細</h2>
                        <p className="sub">選択した法人情報・カスタマイズ明細の画面更新履歴を、新しい順に最大20行表示します。</p></div>
                        <button className="btn secondary" type="button" onClick={() => {
                            requestController.current?.abort(); setHistoryBusy(false); setPage(historyReturn);
                        }}>詳細画面へ戻る</button>
                    </div>
                    <div className="panel historyTable">
                        {historyError && <div className="error" role="alert">{historyError}
                            <button className="btn secondary" type="button" onClick={() => void showHistory()}>再取得</button></div>}
                        <p className="sub">履歴機能の導入前・Excel取込・DBへの直接更新は含みません。更新者はログインした担当者コードで記録します。</p>
                        <div className="tableWrap"><table><thead><tr>
                            {["更新日時", "更新者", "更新項目", "更新前登録値", "更新後登録値"].map((label) => <th key={label}>{label}</th>)}
                        </tr></thead><tbody>{history.map((row) => <tr key={row.history_id}>
                            <td>{new Date(row.changed_at).toLocaleString("ja-JP", { timeZone: "Asia/Tokyo" })}</td>
                            <td>{row.changed_by}{row.changed_by_name && ` ${row.changed_by_name}`}</td>
                            <td>{row.entity_type === "head" ? "法人/環境情報" : "カスタマイズ詳細"} / {row.field_label}</td>
                            <td className="historyValue">{row.old_value ?? "（未入力）"}</td><td className="historyValue">{row.new_value ?? "（未入力）"}</td>
                        </tr>)}
                        {!history.length && <tr><td colSpan={5}>{historyBusy ? "更新履歴を読み込み中です…" :
                            historyError ? "更新履歴を取得できませんでした。" : "画面からの更新履歴はありません。"}</td></tr>}
                        </tbody></table></div>
                    </div>
                </>}

                {page === "master" && <>
                    <div className="head"><div><h2 ref={headingRef} tabIndex={-1}>マスタメンテナンス</h2>
                        <p className="sub">システムで使用する選択肢を管理します。</p></div></div>
                    {metadata && user.role === "admin" && <MasterMaintenance metadata={metadata} user={user} onBusyChange={setSaving}
                        onOwnProfileChanged={refreshOwnProfile}
                        onMasters={(masters) => setMetadata({ ...metadata, masters })} />}
                </>}
            </div>
        </main>
        {picker && metadata && <CorporationPicker metadata={metadata} product={(picker === "edit" ? editConditions : viewConditions).product}
            onClose={() => setPicker(null)} onSelect={(corporation) => {
                const update = picker === "edit" ? setEditConditions : setViewConditions;
                update((current) => ({ ...current, corporationProduct: corporation.product_kbn,
                    identifier: corporation.houzin_id, corporationName: corporation.houzin_name }));
                setPicker(null);
            }} />}
        {notice && <div className="toast" role="status">{notice}</div>}
        {passwordDialog && <Modal title="パスワード変更" busy={saving} onClose={() => setPasswordDialog(false)}>
            <PasswordChangeForm onComplete={passwordChanged} onBusyChange={setSaving} />
        </Modal>}
    </section>;
}
