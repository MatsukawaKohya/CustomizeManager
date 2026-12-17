import { useRef, useState, useSyncExternalStore, type PointerEvent } from "react";
import { BODY_FIELDS, DEFAULT_SEARCH_COLUMN_KEYS, DEFAULT_SEARCH_COLUMN_ORDER, HEADER_FIELDS, InputError, MIN_SEARCH_COLUMN_WIDTH,
    moveSearchColumn, parseSearchColumnLayout, parseVisibleSearchColumns, SEARCH_COLUMNS, searchColumn, searchDisplayValue,
    type MasterRow, type SearchColumnKey, type SearchColumnLayout, type SearchConditions, type SearchResult, type SearchRow,
    type SearchTableColumnKey } from "../lib/customizations";

const COLUMN_STORAGE_KEY = "customize-manager-search-columns";
const LAYOUT_STORAGE_KEY = "customize-manager-search-column-layout";
const COLUMN_STORAGE_EVENT = "customize-search-columns-changed";
const DEFAULT_LAYOUT: SearchColumnLayout = { order: DEFAULT_SEARCH_COLUMN_ORDER, widths: {} };

function columnsSnapshot() {
    try { return window.localStorage.getItem(COLUMN_STORAGE_KEY) ?? ""; }
    catch { return "unavailable"; }
}

function layoutSnapshot() {
    try { return window.localStorage.getItem(LAYOUT_STORAGE_KEY) ?? ""; }
    catch { return "unavailable"; }
}

function subscribeColumns(callback: () => void) {
    window.addEventListener("storage", callback);
    window.addEventListener(COLUMN_STORAGE_EVENT, callback);
    return () => {
        window.removeEventListener("storage", callback);
        window.removeEventListener(COLUMN_STORAGE_EVENT, callback);
    };
}

function storedColumns(snapshot: string): { keys: readonly SearchColumnKey[]; message: string } {
    if (!snapshot) return { keys: DEFAULT_SEARCH_COLUMN_KEYS, message: "" };
    if (snapshot === "unavailable") return {
        keys: DEFAULT_SEARCH_COLUMN_KEYS, message: "このブラウザーでは表示項目を保存できません。この画面でのみ変更できます。"
    };
    try { return { keys: parseVisibleSearchColumns(JSON.parse(snapshot)), message: "" }; }
    catch (error: unknown) {
        if (!(error instanceof SyntaxError) && !(error instanceof InputError)) throw error;
        return { keys: DEFAULT_SEARCH_COLUMN_KEYS, message: "保存された表示項目を読み込めません。標準表示に戻しました。選び直してください。" };
    }
}

function storedLayout(snapshot: string): { layout: SearchColumnLayout; message: string } {
    if (!snapshot) return { layout: DEFAULT_LAYOUT, message: "" };
    if (snapshot === "unavailable") return {
        layout: DEFAULT_LAYOUT, message: "このブラウザーでは列の配置を保存できません。この画面でのみ変更できます。"
    };
    try { return { layout: parseSearchColumnLayout(JSON.parse(snapshot)), message: "" }; }
    catch (error: unknown) {
        if (!(error instanceof SyntaxError) && !(error instanceof InputError)) throw error;
        return { layout: DEFAULT_LAYOUT, message: "保存された列の配置を読み込めません。標準配置に戻しました。配置を設定し直してください。" };
    }
}

function defaultColumnWidth(key: SearchTableColumnKey): number {
    if (key === "actions") return 110;
    const column = searchColumn(key);
    const definition = (column.scope === "head" ? HEADER_FIELDS : BODY_FIELDS)[column.field];
    if (definition.kind === "multiline") return 320;
    if (column.field === "houzin_name") return 220;
    if (definition.kind === "datetime") return 180;
    if (definition.kind === "date") return 150;
    if (definition.kind === "year" || definition.kind === "decimal") return 120;
    return Math.max(120, definition.label.length * 12 + 54);
}

export function CorporationTable({ result, mode, busy, failed, masters, sort, direction, onSort, onOpen, onPage }: {
    result: SearchResult | null; mode: "edit" | "view"; busy: boolean; failed: boolean; masters: MasterRow[];
    sort: SearchConditions["sort"]; direction: SearchConditions["direction"]; onSort: (column: SearchColumnKey) => void;
    onOpen: (row: SearchRow) => void; onPage: (page: number) => void;
}) {
    const snapshot = useSyncExternalStore(subscribeColumns, columnsSnapshot, () => "");
    const savedLayout = useSyncExternalStore(subscribeColumns, layoutSnapshot, () => "");
    const stored = storedColumns(snapshot);
    const layoutStore = storedLayout(savedLayout);
    const [chosenKeys, setChosenKeys] = useState<readonly SearchColumnKey[] | null>(null);
    const [chosenLayout, setChosenLayout] = useState<SearchColumnLayout | null>(null);
    const [storageMessage, setStorageMessage] = useState("");
    const [layoutStorageMessage, setLayoutStorageMessage] = useState("");
    const [draggedKey, setDraggedKey] = useState<SearchTableColumnKey | null>(null);
    const [dropTarget, setDropTarget] = useState<SearchTableColumnKey | null>(null);
    const [resizingKey, setResizingKey] = useState<SearchTableColumnKey | null>(null);
    const resize = useRef<{
        key: SearchTableColumnKey; pointerId: number; startX: number; startWidth: number;
        element: HTMLSpanElement; original: SearchColumnLayout; next: SearchColumnLayout;
    } | null>(null);
    const visibleKeys = chosenKeys ?? stored.keys;
    const layout = chosenLayout ?? layoutStore.layout;
    const tableKeys = layout.order.filter((key) => key === "actions" || visibleKeys.includes(key));
    const columnCount = tableKeys.length - 1;
    const columnWidth = (key: SearchTableColumnKey) => layout.widths[key] ?? defaultColumnWidth(key);
    const messages = [storageMessage || stored.message, layoutStorageMessage || layoutStore.message].filter(Boolean);
    function changeColumns(keys: readonly SearchColumnKey[]) {
        setChosenKeys(keys);
        try {
            window.localStorage.setItem(COLUMN_STORAGE_KEY, JSON.stringify(keys));
            window.dispatchEvent(new Event(COLUMN_STORAGE_EVENT));
            setStorageMessage("");
        } catch {
            setStorageMessage("表示項目を保存できません。この画面でのみ変更しました。");
        }
    }

    function changeLayout(next: SearchColumnLayout) {
        setChosenLayout(next);
        try {
            window.localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(next));
            window.dispatchEvent(new Event(COLUMN_STORAGE_EVENT));
            setLayoutStorageMessage("");
        } catch {
            setLayoutStorageMessage("列の配置を保存できません。この画面でのみ変更しました。");
        }
    }

    function moveColumn(source: SearchTableColumnKey, target: SearchTableColumnKey) {
        changeLayout({ ...layout, order: moveSearchColumn(layout.order, source, target) });
    }

    function startResize(event: PointerEvent<HTMLSpanElement>, key: SearchTableColumnKey) {
        if (event.button !== 0 || !event.isPrimary) return;
        event.preventDefault(); event.stopPropagation();
        event.currentTarget.focus();
        event.currentTarget.setPointerCapture(event.pointerId);
        resize.current = { key, pointerId: event.pointerId, startX: event.clientX, startWidth: columnWidth(key),
            element: event.currentTarget, original: layout, next: layout };
        setResizingKey(key);
    }

    function updateResize(event: PointerEvent<HTMLSpanElement>) {
        const active = resize.current;
        if (!active || active.pointerId !== event.pointerId) return;
        const width = Math.max(MIN_SEARCH_COLUMN_WIDTH, Math.round(active.startWidth + event.clientX - active.startX));
        active.next = { ...active.original, widths: { ...active.original.widths, [active.key]: width } };
        setChosenLayout(active.next);
    }

    function finishResize(event: PointerEvent<HTMLSpanElement>) {
        updateResize(event);
        const active = resize.current;
        if (!active || active.pointerId !== event.pointerId) return;
        resize.current = null; setResizingKey(null);
        changeLayout(active.next);
        if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    }

    function cancelResize() {
        const active = resize.current;
        if (!active) return;
        resize.current = null; setResizingKey(null);
        setChosenLayout(active.original);
        if (active.element.hasPointerCapture(active.pointerId)) active.element.releasePointerCapture(active.pointerId);
    }

    function resetColumnWidth(key: SearchTableColumnKey) {
        const widths = { ...layout.widths };
        delete widths[key];
        changeLayout({ ...layout, widths });
    }

    const total = result?.total ?? 0;
    const pages = result ? Math.max(1, Math.ceil(total / result.pageSize)) : 1;
    const text = (value: string | null) => <span className="cellText" title={value ?? undefined}>{value || "－"}</span>;
    return (
        <div className="panel" aria-busy={busy}>
            <details className="columnSettings">
                <summary>表示項目を変更（{columnCount} / {SEARCH_COLUMNS.length}項目）</summary>
                <p className="sub">チェックで表示・非表示を切り替えます。設定はこのブラウザーに保存します。CSVは非表示も含む全項目・全検索結果を出力します。</p>
                {(["head", "body"] as const).map((scope) => <fieldset className="columnGroup" key={scope}>
                    <legend>{scope === "head" ? "法人/環境情報" : "カスタマイズ明細"}</legend>
                    <div className="columnOptions">{SEARCH_COLUMNS.filter((column) => column.scope === scope).map((column) =>
                        <label className="columnOption" key={column.key}><input type="checkbox"
                            checked={visibleKeys.includes(column.key)}
                            disabled={columnCount === 1 && visibleKeys.includes(column.key)}
                            onChange={(event) => changeColumns(event.target.checked ?
                                [...visibleKeys, column.key] : visibleKeys.filter((key) => key !== column.key))} />{column.label}</label>)}</div>
                </fieldset>)}
                <div className="actions">
                    <button className="btn secondary" type="button" onClick={() => changeColumns(DEFAULT_SEARCH_COLUMN_KEYS)}>標準表示に戻す</button>
                    <button className="btn secondary" type="button" onClick={() => changeColumns(SEARCH_COLUMNS.map((column) => column.key))}>すべて表示</button>
                    <button className="btn secondary" type="button" onClick={() => changeLayout(DEFAULT_LAYOUT)}>列の配置をリセット</button>
                </div>
            </details>
            <p className="sub columnHelp">列見出し左の⠿をドラッグして左右に移動、右端をドラッグして幅を調整できます。右端のダブルクリックで列幅を戻します。</p>
            {messages.length > 0 && <p className="note" role="status">{messages.join(" ")}</p>}
            <div className="tableWrap"><table className={`customizableTable${resizingKey ? " resizingColumns" : ""}`}
                style={{ width: tableKeys.reduce((totalWidth, key) => totalWidth + columnWidth(key), 0) }}>
                <caption className="sr-only">カスタマイズ検索結果</caption>
                <colgroup>{tableKeys.map((key) => <col key={key} style={{ width: columnWidth(key) }} />)}</colgroup>
                <thead><tr>{tableKeys.map((key) => {
                    const label = key === "actions" ? "操作" : searchColumn(key).label;
                    const dropPosition = dropTarget === key && draggedKey !== null && draggedKey !== key ?
                        layout.order.indexOf(draggedKey) < layout.order.indexOf(key) ? "after" : "before" : undefined;
                    return <th key={key} scope="col" aria-label={label} data-column-key={key} data-drop-position={dropPosition}
                        className={draggedKey === key ? "draggingColumn" : undefined}
                        aria-sort={key === "actions" ? undefined : sort !== key ? "none" : direction === "asc" ? "ascending" : "descending"}
                        onDragOver={(event) => {
                            if (draggedKey === null) return;
                            event.preventDefault(); event.dataTransfer.dropEffect = "move"; setDropTarget(key);
                        }} onDrop={(event) => {
                            if (draggedKey === null) return;
                            event.preventDefault(); event.stopPropagation();
                            moveColumn(draggedKey, key); setDraggedKey(null); setDropTarget(null);
                        }}>
                        <div className="columnHeaderContent">
                            <button className="columnDragHandle" type="button" draggable={!busy} disabled={busy}
                                aria-label={`${label}の列を移動`} title="ドラッグで左右へ移動（←・→キーも使用可）"
                                onDragStart={(event) => {
                                    event.dataTransfer.effectAllowed = "move";
                                    event.dataTransfer.setData("application/x-customize-manager-column", key);
                                    setDraggedKey(key); setDropTarget(null);
                                }} onDragEnd={() => { setDraggedKey(null); setDropTarget(null); }}
                                onKeyDown={(event) => {
                                    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                                    event.preventDefault();
                                    const target = tableKeys[tableKeys.indexOf(key) + (event.key === "ArrowLeft" ? -1 : 1)];
                                    if (target) moveColumn(key, target);
                                }}><span aria-hidden="true">⠿</span></button>
                            {key === "actions" ? <span>{label}</span> :
                                <button className="sortButton" type="button" disabled={busy} title={label} onClick={() => onSort(key)}>
                                    {label} <span aria-hidden="true">{sort === key ? direction === "asc" ? "▲" : "▼" : "↕"}</span>
                                </button>}
                        </div>
                        <span className="columnResizeHandle" role="separator" aria-orientation="vertical" tabIndex={0}
                            aria-label={`${label}の列幅を変更`} aria-valuemin={MIN_SEARCH_COLUMN_WIDTH} aria-valuenow={columnWidth(key)}
                            title="ドラッグで幅を調整、ダブルクリックで元の幅（←・→キーも使用可）"
                            onPointerDown={(event) => startResize(event, key)} onPointerMove={updateResize} onPointerUp={finishResize}
                            onPointerCancel={cancelResize} onLostPointerCapture={cancelResize} onDoubleClick={() => resetColumnWidth(key)}
                            onKeyDown={(event) => {
                                if (event.key === "Escape") { cancelResize(); return; }
                                if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                                event.preventDefault();
                                changeLayout({ ...layout, widths: { ...layout.widths,
                                    [key]: Math.max(MIN_SEARCH_COLUMN_WIDTH, columnWidth(key) + (event.key === "ArrowLeft" ? -10 : 10)) } });
                            }} />
                    </th>;
                })}</tr></thead>
                <tbody>{result?.rows.map((row) => <tr key={`${row.product_kbn}:${row.houzin_id}:${row.body_id ?? "head"}`}>
                    {tableKeys.map((key) => {
                        if (key === "actions") return <td key={key}><button type="button" className="link" disabled={busy} onClick={() => onOpen(row)}>
                            {mode === "edit" ? row.body_id ? "明細を編集" : "法人情報を編集" : "照会"}</button></td>;
                        const value = searchDisplayValue(row, key, masters);
                        return <td key={key}>{key === "function_content" && !row.body_id ?
                            <span className="badge neutral">環境情報のみ</span> :
                            text(value)}</td>;
                    })}
                </tr>)}
                {!result?.rows.length && <tr><td colSpan={tableKeys.length}>{busy ? "Cus一覧DBから検索中です…" :
                    failed ? "検索結果を取得できませんでした。上のメッセージを確認して再取得してください。" : "条件に一致するデータがありません。"}</td></tr>}
                </tbody>
            </table></div>
            <div className="pagination">
                <p className="sub" role="status">{busy ? "検索中…" : failed ? "取得失敗" :
                    `${total.toLocaleString("ja-JP")}件中 ${total ? (result!.page - 1) * result!.pageSize + 1 : 0}〜${result ? Math.min(result.page * result.pageSize, total) : 0}件を表示`}</p>
                <div className="buttonGroup">
                    <button className="btn secondary" type="button" disabled={busy || !result || result.page <= 1}
                        onClick={() => result && onPage(result.page - 1)}>前へ</button>
                    <span className="sub">{result?.page ?? 1} / {pages}ページ</span>
                    <button className="btn secondary" type="button" disabled={busy || !result || result.page >= pages}
                        onClick={() => result && onPage(result.page + 1)}>次へ</button>
                </div>
            </div>
        </div>
    );
}
