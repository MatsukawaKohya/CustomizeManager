"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CorporationPicker, Modal } from "./components/corporation-dialog";
import { CorporationTable } from "./components/corporation-table";
import { SearchPanel } from "./components/search-panel";
import { FieldGrid } from "./components/customization-form";
import { MasterMaintenance } from "./components/master-maintenance";
import { LoginForm } from "./components/login-form";
import { PasswordChangeForm } from "./components/password-change-form";
import { ThemeToggle } from "./components/theme-control";
import { AUTH_PROVIDER_NAMES, canEdit, ROLE_NAMES, type SessionUser } from "./lib/staff";
import {
    BODY_FIELDS, CORPORATION_CREATION_ENABLED, fieldEditable, HEADER_FIELDS, INITIAL_SEARCH,
    matchingCorporations, searchConditionsForMode, selectSearchCorporation,
    type FieldValues, type HistoryRow, type Metadata,
    type MasterRow, type RecordDetail, type RecordKey, type SearchColumnKey, type SearchConditions,
    type SearchResult, type SearchRow
} from "./lib/customizations";
import { errorMessage, requestCsv, requestJson, SESSION_INVALID_EVENT } from "./lib/client-api";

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

function searchInput(conditions: SearchConditions, page = 1) {
    return { product: conditions.product, corporationProduct: conditions.corporationProduct,
        identifier: conditions.identifier, corporationType: conditions.corporationType,
        filters: conditions.filters, sort: conditions.sort, direction: conditions.direction, page, pageSize: 50 };
}

function changes(original: FieldValues, draft: FieldValues, fields: typeof HEADER_FIELDS, masters: readonly MasterRow[]): FieldValues {
    return Object.fromEntries(Object.entries(draft).filter(([field, value]) => {
        if (!fields[field] || !fieldEditable(fields[field], masters)) return false;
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
    const [picker, setPicker] = useState<{ mode: "edit" | "view"; searchOnSelect: boolean } | null>(null);
    const [mode, setMode] = useState<"edit" | "view">("view");
    const [applied, setApplied] = useState<SearchConditions>(INITIAL_SEARCH);
    const [results, setResults] = useState<SearchResult | null>(null);
    const [searchBusy, setSearchBusy] = useState(false);
    const [exportBusy, setExportBusy] = useState(false);
    const [newCorporation, setNewCorporation] = useState<{
        product: string; identifier: string; name: string; header: FieldValues;
    } | null>(null);
    const [creationError, setCreationError] = useState("");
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
    const headerChanges = record?.bodyId === null ? changes(record.header, draftHeader, HEADER_FIELDS, metadata?.masters ?? []) : {};
    const bodyChanges = record?.body ? changes(record.body, draftBody, BODY_FIELDS, metadata?.masters ?? []) : {};
    const dirty = Object.keys(headerChanges).length + Object.keys(bodyChanges).length > 0;
    const creationDirty = Boolean(newCorporation && (newCorporation.product || newCorporation.identifier ||
        newCorporation.name || Object.values(newCorporation.header).some((value) => value?.trim())));
    const editing = page === "editDetail" && user !== null && canEdit(user);
    const selectedCorporation = metadata?.corporations.find((corporation) =>
        corporation.product_kbn === applied.corporationProduct && corporation.houzin_id === applied.identifier);

    const clearLogin = useCallback((message: string) => {
        requestController.current?.abort();
        setUser(null); setCheckingSession(false); setAuthMessage(message); setPage("home");
        setMetadata(null); setMetadataError(""); setRecord(null); setResults(null);
        setDraftHeader({}); setDraftBody({}); setEditConditions(INITIAL_SEARCH); setViewConditions(INITIAL_SEARCH);
        setHistory([]); setPicker(null); setPasswordDialog(false); setError(""); setSaveError(""); setNotice("");
        setNewCorporation(null); setCreationError(""); setExportBusy(false);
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
        if (!dirty && !creationDirty && !saving) return;
        const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); };
        window.addEventListener("beforeunload", beforeUnload);
        return () => window.removeEventListener("beforeunload", beforeUnload);
    }, [dirty, creationDirty, saving]);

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
        setSearchBusy(false); setDetailBusy(false); setHistoryBusy(false); setExportBusy(false); setError("");
        if (next === "editSearch" || next === "inquiry" || next === "master") setMetadataRefresh((value) => value + 1);
        setPage(next);
    }

    async function runSearch(conditions: SearchConditions, selectedMode: "edit" | "view", pageNumber = 1) {
        if (!user || (selectedMode === "edit" && !canEdit(user))) { setError("編集対象検索を利用する権限がありません。"); return; }
        conditions = searchConditionsForMode(conditions, selectedMode);
        if (!conditions.corporationProduct) {
            conditions = { ...conditions, identifier: conditions.identifier.trim() };
            if (conditions.identifier) {
                if (!metadata) { setError("法人の選択肢を読み込んでから検索してください。"); return; }
                const candidates = matchingCorporations(metadata.corporations, conditions.identifier, conditions.product);
                if (!candidates.length) { setError("法人識別子に一致する法人がありません。入力や製品区分を確認してください。"); return; }
                if (candidates.length > 1) {
                    setError(""); setPicker({ mode: selectedMode, searchOnSelect: true });
                    return;
                }
                conditions = selectSearchCorporation(conditions, candidates[0]);
                const update = selectedMode === "edit" ? setEditConditions : setViewConditions;
                update(conditions);
            }
        }
        if (selectedMode === "edit" && (!conditions.identifier || !conditions.corporationProduct)) {
            setError("編集では、法人識別子を入力するか候補から対象法人を選択してください。");
            return;
        }
        requestController.current?.abort();
        const controller = new AbortController();
        requestController.current = controller;
        setApplied(conditions); setMode(selectedMode); setPage("searchResults");
        setSearchBusy(true); setError(""); setResults(null);
        try {
            const data = await requestJson<SearchResult>("/api/corporations/search", { method: "POST",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify(searchInput(conditions, pageNumber)),
                signal: controller.signal });
            if (!controller.signal.aborted) setResults(data);
        } catch (failure: unknown) { if (!controller.signal.aborted) setError(errorMessage(failure)); }
        finally { if (!controller.signal.aborted) setSearchBusy(false); }
    }

    async function openRecord(row: Pick<SearchRow, "product_kbn" | "houzin_id" | "body_id">, edit = mode === "edit") {
        if (edit && (!user || !canEdit(user))) { setError("編集する権限がありません。"); return; }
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
                setTab(edit && data.record.body ? "body" : "head"); setPage(edit ? "editDetail" : "detail");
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
            setMetadataRefresh((value) => value + 1);
            await runSearch(applied, mode, results?.page ?? 1);
            setError((current) => current ? `保存は完了しましたが、検索結果を再取得できませんでした。${current}` : current);
        } catch (failure: unknown) { setSaveError(errorMessage(failure)); }
        finally { setSaving(false); }
    }

    async function createHeader() {
        if (!newCorporation || saving) return;
        if (!CORPORATION_CREATION_ENABLED) { setCreationError("法人情報の新規登録は現在停止しています。"); return; }
        if (!user || !canEdit(user)) { setCreationError("法人情報を登録する権限がありません。"); return; }
        setSaving(true); setCreationError("");
        try {
            const { record: created } = await requestJson<{ record: RecordDetail }>("/api/corporations", {
                method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(newCorporation)
            });
            const name = created.header.houzin_name;
            if (typeof name !== "string" || !name.trim()) {
                throw new Error("登録応答に法人名がありません。再登録せず、法人情報を再取得してください。");
            }
            const conditions: SearchConditions = { ...INITIAL_SEARCH, product: created.product,
                corporationProduct: created.product, identifier: created.identifier,
                corporationName: name };
            setNewCorporation(null); setEditConditions(conditions); setMetadataRefresh((value) => value + 1);
            setNotice("法人/環境情報を登録しました。カスタマイズ明細は作成していません。");
            await runSearch(conditions, "edit");
            setError((current) => current ? `法人情報の登録は完了しましたが、検索結果を再取得できませんでした。${current}` : current);
        } catch (failure: unknown) { setCreationError(errorMessage(failure)); }
        finally { setSaving(false); }
    }

    function closeCreation() {
        if (!creationDirty || window.confirm("入力中の法人情報を破棄して閉じますか？")) setNewCorporation(null);
    }

    function sortResults(column: SearchColumnKey) {
        const conditions: SearchConditions = { ...applied, sort: column,
            direction: applied.sort === column && applied.direction === "asc" ? "desc" : "asc" };
        const update = mode === "edit" ? setEditConditions : setViewConditions;
        update((current) => ({ ...current, sort: conditions.sort, direction: conditions.direction }));
        void runSearch(conditions, mode);
    }

    async function exportResults() {
        if (!results || exportBusy || searchBusy) return;
        requestController.current?.abort();
        const controller = new AbortController();
        requestController.current = controller;
        setExportBusy(true); setError("");
        try {
            const blob = await requestCsv("/api/corporations/search", { method: "POST",
                headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...searchInput(applied), export: "csv" }),
                signal: controller.signal });
            if (controller.signal.aborted) return;
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url; link.download = `GrowOne_カスタマイズ一覧_${new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Tokyo" })}.csv`;
            try { document.body.append(link); link.click(); }
            finally { link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 1000); }
            setNotice("検索条件に一致する全件のCSVを出力しました。");
        } catch (failure: unknown) { if (!controller.signal.aborted) setError(errorMessage(failure)); }
        finally { setExportBusy(false); }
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
            <div className="hero"><h1>GrowOne財務会計<br />カスタマイズ照会システム</h1></div>
            <div className="loginSide"><div className="card loginCard">
                <ThemeToggle />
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
            <div className="brand">GrowOne財務会計<br />カスタマイズ照会システム</div>
            <nav aria-label="メインメニュー">{NAVIGATION.filter((item) => item.page !== "master" || user.role === "admin").map((item) =>
                <button key={item.page} type="button" className={`nav${activeNavigation() === item.page ? " active" : ""}`}
                    aria-current={activeNavigation() === item.page ? "page" : undefined}
                    disabled={saving || (item.page === "editSearch" && !canEdit(user)) || (item.page === "master" && user.role !== "admin")}
                    onClick={() => navigate(item.page)}><span aria-hidden="true">{item.icon} </span>{item.label}</button>)}</nav>
            <button type="button" className="nav logout" disabled={saving} onClick={() => void logout()}>↪ ログアウト</button>
        </aside>
        <main id="main-content">
            <header className="top"><span>{TITLES[page]}</span><div className="authUser sub">
                <ThemeToggle />
                <span className="authUserName" title={`${user.tanto_name} (${user.tanto_code})`}>{user.tanto_name} ({user.tanto_code})</span>
                <span className="badge neutral">{ROLE_NAMES[user.role]}</span>
                <span className="badge neutral">{AUTH_PROVIDER_NAMES[user.auth_provider]}</span>
                {user.auth_provider === "local" && <button className="btn secondary compactButton" type="button" disabled={saving}
                    onClick={() => setPasswordDialog(true)}>パスワード変更</button>}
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
                {metadata && Object.keys(metadata.legacyChoices).length > 0 && <p className="note">
                    設計の選択肢に一致しない既存値は原文を保持しています。「未対応の既存値」として表示し、検索値から選択できます。
                </p>}

                {page === "home" && <>
                    <div className="head"><div><h2 ref={headingRef} tabIndex={-1}>メニュー</h2>
                        <p className="sub">法人別の環境情報とカスタマイズ履歴を確認します。</p></div></div>
                    <div className="cards">
                        <button className="card menu" type="button" disabled={!canEdit(user)} onClick={() => navigate("editSearch")}><b>編集</b>法人を選択して情報・明細を編集。</button>
                        <button className="card menu" type="button" onClick={() => navigate("inquiry")}><b>照会</b>法人・カスタマイズを検索、確認</button>
                        {user.role === "admin" && <button className="card menu" type="button" onClick={() => navigate("master")}><b>マスタメンテナンス</b>管理者のみ利用可能</button>}
                    </div>
                    <p className="sub modeNotice">権限と区分マスターの編集可否設定で操作範囲を制限します。明細の新規登録・複製・削除は画面から行えません。</p>
                    <div className="sync">データ同期日：{metadata?.latestRegistration?.slice(0, 10).replaceAll("-", ".") ?? "未確認"}
                        <div>最新のデータ登録日時から表示（同期履歴は未管理）</div>
                        {metadata && <div>法人 {metadata.headerCount}件 ／ カスタマイズ {metadata.bodyCount.toLocaleString("ja-JP")}件</div>}
                    </div>
                </>}

                {(page === "editSearch" || page === "inquiry") && <>
                    <div className="head"><div><h2 ref={headingRef} tabIndex={-1}>{TITLES[page]}</h2>
                        <p className="sub">条件を指定し、次画面で検索結果を確認します。</p></div>
                        {page === "editSearch" && CORPORATION_CREATION_ENABLED && <button className="btn primary" type="button" disabled={!metadata}
                            onClick={() => { setCreationError(""); setNewCorporation({ product: "", identifier: "", name: "", header: {} }); }}>
                            ＋ 法人情報の新規登録</button>}
                    </div>
                    {page === "editSearch" && !CORPORATION_CREATION_ENABLED && <p className="sub">法人情報の新規登録は現在停止しています。</p>}
                    <SearchPanel prefix={page === "editSearch" ? "edit" : "view"}
                        conditions={page === "editSearch" ? editConditions : viewConditions}
                        metadata={metadata} disabled={!metadata}
                        onChange={(conditions) => {
                            const selectedMode = page === "editSearch" ? "edit" : "view";
                            const update = selectedMode === "edit" ? setEditConditions : setViewConditions;
                            update(searchConditionsForMode(conditions, selectedMode));
                        }}
                        onSelect={() => setPicker({ mode: page === "editSearch" ? "edit" : "view", searchOnSelect: page === "editSearch" })}
                        onSearch={() => void runSearch(page === "editSearch" ? editConditions : viewConditions, page === "editSearch" ? "edit" : "view")} />
                </>}

                {page === "searchResults" && <>
                    <div className="head"><div><h2 ref={headingRef} tabIndex={-1}>
                        {mode === "edit" ? "編集対象検索結果" : "検索結果／カスタマイズ一覧"}</h2>
                        <p className="sub">{mode === "edit" ? "編集" : "照会"}するデータを選択してください。</p></div>
                        <button className="btn secondary" type="button" disabled={searchBusy || detailBusy || exportBusy || !results}
                            onClick={() => void exportResults()}>{exportBusy ? "CSV出力中…" : "全件CSV出力"}</button>
                        <button className="btn secondary" type="button" onClick={() => navigate(mode === "edit" ? "editSearch" : "inquiry")}>検索条件へ戻る</button>
                    </div>
                    {mode === "edit" && <div className="panel">
                        <div className="head"><div><h3>{applied.identifier} {selectedCorporation?.houzin_name ?? applied.corporationName}</h3>
                            <p className="sub">法人情報の編集と、下の一覧から選ぶ明細の編集は別々に保存します。</p></div>
                            <button className="btn primary" type="button" disabled={detailBusy || searchBusy || !selectedCorporation}
                                onClick={() => selectedCorporation && void openRecord({ product_kbn: selectedCorporation.product_kbn,
                                    houzin_id: selectedCorporation.houzin_id, body_id: null })}>法人/環境情報を編集</button>
                        </div>
                    </div>}
                    <CorporationTable result={results} mode={mode} busy={searchBusy || detailBusy || exportBusy} failed={Boolean(error) && !results}
                        masters={metadata?.masters ?? []}
                        sort={applied.sort} direction={applied.direction} onSort={sortResults}
                        onOpen={(row) => void openRecord(row)} onPage={(value) => void runSearch(applied, mode, value)} />
                </>}

                {(page === "detail" || page === "editDetail") && record && <>
                    <div className="head"><div><h2 ref={headingRef} tabIndex={-1}>{editing ?
                        record.bodyId === null ? "法人/環境情報編集" : "カスタマイズ明細編集" : TITLES[page]}</h2>
                        <p className="sub">{record.identifier} {record.header.houzin_name}
                            {record.body && ` ／ ${record.body.fiscal_year}年度　項番 ${record.body.customize_no}`}</p></div>
                        <div className="stackActions">
                            <button className="btn secondary" type="button" disabled={saving} onClick={backToResults}>検索結果へ戻る</button>
                            <button className="btn secondary" type="button" disabled={saving} onClick={() => void showHistory()}>更新履歴</button>
                            {!editing && canEdit(user) && <button className="btn primary" type="button" disabled={tab === "body" && !record.body}
                                onClick={() => void openRecord({ product_kbn: record.product, houzin_id: record.identifier,
                                    body_id: tab === "head" ? null : record.bodyId }, true)}>
                                {tab === "head" ? "法人情報を編集" : "明細を編集"}</button>}
                        </div>
                    </div>
                    {editing && <p className="note">{record.bodyId === null ? "法人/環境情報" : "このカスタマイズ明細"}のみ更新します。
                        編集できる項目は区分マスター019の機能コード1で管理します。主キー・登録更新情報は自動管理です。</p>}
                    {!editing && <div className="tabs" role="tablist" aria-label="詳細の切り替え">
                        <button className={`tab${tab === "head" ? " on" : ""}`} type="button" role="tab" id="head-tab"
                            aria-selected={tab === "head"} aria-controls="head-panel" onClick={() => setTab("head")}>法人/環境情報</button>
                        <button className={`tab${tab === "body" ? " on" : ""}`} type="button" role="tab" id="body-tab"
                            aria-selected={tab === "body"} aria-controls="body-panel" onClick={() => setTab("body")}>カスタマイズ詳細</button>
                    </div>}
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
                        {(!editing || record.bodyId === null) && <div id="head-panel" role={!editing ? "tabpanel" : undefined}
                            aria-labelledby={!editing ? "head-tab" : undefined} className="panel" hidden={!editing && tab !== "head"}>
                            <FieldGrid prefix="head" fields={HEADER_FIELDS} values={editing ? draftHeader : record.header}
                                editing={editing} disabled={saving} masters={metadata?.masters ?? []}
                                onChange={(field, value) => setDraftHeader((current) => ({ ...current, [field]: value }))} />
                        </div>}
                        {(!editing || record.bodyId !== null) && <div id="body-panel" role={!editing ? "tabpanel" : undefined}
                            aria-labelledby={!editing ? "body-tab" : undefined} className="panel" hidden={!editing && tab !== "body"}>
                            {record.body ? <FieldGrid prefix="body" fields={BODY_FIELDS} values={editing ? draftBody : record.body}
                                editing={editing} disabled={saving} masters={metadata?.masters ?? []}
                                onChange={(field, value) => setDraftBody((current) => ({ ...current, [field]: value }))} /> :
                                <p className="sub">この法人にはカスタマイズ明細がありません。法人/環境情報を確認できます。</p>}
                        </div>}
                        {saveError && <div className="error" role="alert">{saveError} 入力内容は保持しています。</div>}
                        {editing && <div className="actions">
                            <span className="sub">{dirty ? "未保存の変更があります。" : "変更はありません。"}</span>
                            <button className="btn secondary" type="button" disabled={saving} onClick={backToResults}>キャンセル</button>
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
                        onMasters={(masters) => { setMetadata({ ...metadata, masters }); setMetadataRefresh((value) => value + 1); }} />}
                </>}
            </div>
        </main>
        {picker && metadata && <CorporationPicker metadata={metadata} product={(picker.mode === "edit" ? editConditions : viewConditions).product}
            initialIdentifier={(picker.mode === "edit" ? editConditions : viewConditions).identifier}
            onClose={() => setPicker(null)} onSelect={(corporation) => {
                const current = picker.mode === "edit" ? editConditions : viewConditions;
                const conditions = searchConditionsForMode(selectSearchCorporation(current, corporation), picker.mode);
                const update = picker.mode === "edit" ? setEditConditions : setViewConditions;
                update(conditions);
                setPicker(null);
                if (picker.searchOnSelect) void runSearch(conditions, picker.mode);
            }} />}
        {CORPORATION_CREATION_ENABLED && newCorporation && metadata && <Modal title="法人/環境情報の新規登録" busy={saving} onClose={closeCreation}>
            <p className="sub">製品区分・法人識別子・法人名は必須です。同じ製品区分＋識別子は重複登録できません。明細は作成しません。</p>
            <form onSubmit={(event) => { event.preventDefault(); void createHeader(); }}>
                <fieldset disabled={saving} className="formFieldset">
                    <div className="field"><label htmlFor="new-product">製品区分</label>
                        <select id="new-product" data-initial-focus required value={newCorporation.product}
                            onChange={(event) => setNewCorporation({ ...newCorporation, product: event.target.value,
                                header: { ...newCorporation.header, start_version_kbn: null, current_version_kbn: null } })}>
                            <option value="">選択してください</option>
                            {metadata.masters.filter((row) => row.kbn_type_code === "001" && row.del_flg === "0").map((row) =>
                                <option key={row.kbn_code} value={row.kbn_code}>{row.kbn_name}</option>)}
                        </select>
                    </div>
                    <div className="field"><label htmlFor="new-identifier">法人識別子</label>
                        <input id="new-identifier" required maxLength={20} autoComplete="off" value={newCorporation.identifier}
                            onChange={(event) => setNewCorporation({ ...newCorporation, identifier: event.target.value })} />
                    </div>
                    <div className="field"><label htmlFor="new-name">法人名</label>
                        <input id="new-name" required maxLength={100} value={newCorporation.name}
                            onChange={(event) => setNewCorporation({ ...newCorporation, name: event.target.value })} />
                    </div>
                    <FieldGrid prefix="new-head" fields={Object.fromEntries(Object.entries(HEADER_FIELDS).filter(([key]) =>
                        !["product_kbn", "houzin_id", "houzin_name", "ins_date", "ins_user", "upd_date", "upd_user"].includes(key)))}
                        values={{ ...newCorporation.header, product_kbn: newCorporation.product }} editing disabled={saving} masters={metadata.masters}
                        onChange={(field, value) => setNewCorporation((current) => current && ({ ...current,
                            header: { ...current.header, [field]: value } }))} />
                </fieldset>
                {creationError && <p className="error" role="alert">{creationError} 入力内容は保持しています。</p>}
                <div className="actions"><button className="btn secondary" type="button" disabled={saving} onClick={closeCreation}>キャンセル</button>
                    <button className="btn primary" disabled={saving}>{saving ? "登録中…" : "法人情報を登録"}</button></div>
            </form>
        </Modal>}
        {notice && <div className="toast" role="status">{notice}</div>}
        {passwordDialog && <Modal title="パスワード変更" busy={saving} onClose={() => setPasswordDialog(false)}>
            <PasswordChangeForm onComplete={passwordChanged} onBusyChange={setSaving} />
        </Modal>}
    </section>;
}
