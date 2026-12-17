import { useState, useSyncExternalStore } from "react";
import { DEFAULT_SEARCH_COLUMN_KEYS, InputError, parseVisibleSearchColumns, SEARCH_COLUMNS, searchDisplayValue, type MasterRow, type SearchColumnKey,
    type SearchConditions, type SearchResult, type SearchRow } from "../lib/customizations";

const COLUMN_STORAGE_KEY = "customize-manager-search-columns";
const COLUMN_STORAGE_EVENT = "customize-search-columns-changed";

function columnsSnapshot() {
    try { return window.localStorage.getItem(COLUMN_STORAGE_KEY) ?? ""; }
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

export function CorporationTable({ result, mode, busy, failed, masters, sort, direction, onSort, onOpen, onPage }: {
    result: SearchResult | null; mode: "edit" | "view"; busy: boolean; failed: boolean; masters: MasterRow[];
    sort: SearchConditions["sort"]; direction: SearchConditions["direction"]; onSort: (column: SearchColumnKey) => void;
    onOpen: (row: SearchRow) => void; onPage: (page: number) => void;
}) {
    const snapshot = useSyncExternalStore(subscribeColumns, columnsSnapshot, () => "");
    const stored = storedColumns(snapshot);
    const [chosenKeys, setChosenKeys] = useState<readonly SearchColumnKey[] | null>(null);
    const [storageMessage, setStorageMessage] = useState("");
    const visibleKeys = chosenKeys ?? stored.keys;
    const columns = SEARCH_COLUMNS.filter((column) => visibleKeys.includes(column.key));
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
    const total = result?.total ?? 0;
    const pages = result ? Math.max(1, Math.ceil(total / result.pageSize)) : 1;
    const text = (value: string | null) => <span className="cellText" title={value ?? undefined}>{value || "－"}</span>;
    return (
        <div className="panel" aria-busy={busy}>
            <details className="columnSettings">
                <summary>表示項目を変更（{columns.length} / {SEARCH_COLUMNS.length}項目）</summary>
                <p className="sub">チェックで表示・非表示を切り替えます。設定はこのブラウザーに保存します。CSVは非表示も含む全項目・全検索結果を出力します。</p>
                {(["head", "body"] as const).map((scope) => <fieldset className="columnGroup" key={scope}>
                    <legend>{scope === "head" ? "法人/環境情報" : "カスタマイズ明細"}</legend>
                    <div className="columnOptions">{SEARCH_COLUMNS.filter((column) => column.scope === scope).map((column) =>
                        <label className="columnOption" key={column.key}><input type="checkbox"
                            checked={visibleKeys.includes(column.key)}
                            disabled={columns.length === 1 && visibleKeys.includes(column.key)}
                            onChange={(event) => changeColumns(event.target.checked ?
                                [...visibleKeys, column.key] : visibleKeys.filter((key) => key !== column.key))} />{column.label}</label>)}</div>
                </fieldset>)}
                <div className="actions">
                    <button className="btn secondary" type="button" onClick={() => changeColumns(DEFAULT_SEARCH_COLUMN_KEYS)}>標準表示に戻す</button>
                    <button className="btn secondary" type="button" onClick={() => changeColumns(SEARCH_COLUMNS.map((column) => column.key))}>すべて表示</button>
                </div>
            </details>
            {(storageMessage || stored.message) && <p className="note" role="status">{storageMessage || stored.message}</p>}
            <div className="tableWrap"><table>
                <caption className="sr-only">カスタマイズ検索結果</caption>
                <thead><tr><th scope="col">操作</th>{columns.map((column) =>
                    <th key={column.key} scope="col" aria-sort={sort !== column.key ? "none" :
                        direction === "asc" ? "ascending" : "descending"}>
                        <button className="sortButton" type="button" disabled={busy} onClick={() => onSort(column.key)}>
                            {column.label} <span aria-hidden="true">{sort === column.key ? direction === "asc" ? "▲" : "▼" : "↕"}</span>
                        </button>
                    </th>)}</tr></thead>
                <tbody>{result?.rows.map((row) => <tr key={`${row.product_kbn}:${row.houzin_id}:${row.body_id ?? "head"}`}>
                    <td><button type="button" className="link" disabled={busy} onClick={() => onOpen(row)}>
                        {mode === "edit" ? row.body_id ? "明細を編集" : "法人情報を編集" : "照会"}</button></td>
                    {columns.map(({ key }) => {
                        const value = searchDisplayValue(row, key, masters);
                        return <td key={key}>{key === "function_content" && !row.body_id ?
                            <span className="badge neutral">環境情報のみ</span> :
                            text(value)}</td>;
                    })}
                </tr>)}
                {!result?.rows.length && <tr><td colSpan={columns.length + 1}>{busy ? "Cus一覧DBから検索中です…" :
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
