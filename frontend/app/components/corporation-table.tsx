import { SEARCH_COLUMNS, searchDisplayValue, type MasterRow, type SearchColumnKey,
    type SearchConditions, type SearchResult, type SearchRow } from "../lib/customizations";

export function CorporationTable({ result, mode, busy, failed, masters, sort, direction, onSort, onOpen, onPage }: {
    result: SearchResult | null; mode: "edit" | "view"; busy: boolean; failed: boolean; masters: MasterRow[];
    sort: SearchConditions["sort"]; direction: SearchConditions["direction"]; onSort: (column: SearchColumnKey) => void;
    onOpen: (row: SearchRow) => void; onPage: (page: number) => void;
}) {
    const total = result?.total ?? 0;
    const pages = result ? Math.max(1, Math.ceil(total / result.pageSize)) : 1;
    const text = (value: string | null) => <span className="cellText" title={value ?? undefined}>{value || "－"}</span>;
    return (
        <div className="panel" aria-busy={busy}>
            <div className="tableWrap"><table>
                <caption className="sr-only">カスタマイズ検索結果</caption>
                <thead><tr><th scope="col">操作</th>{SEARCH_COLUMNS.map((column) =>
                    <th key={column.key} scope="col" aria-sort={sort !== column.key ? "none" :
                        direction === "asc" ? "ascending" : "descending"}>
                        <button className="sortButton" type="button" disabled={busy} onClick={() => onSort(column.key)}>
                            {column.label} <span aria-hidden="true">{sort === column.key ? direction === "asc" ? "▲" : "▼" : "↕"}</span>
                        </button>
                    </th>)}</tr></thead>
                <tbody>{result?.rows.map((row) => <tr key={`${row.product_kbn}:${row.houzin_id}:${row.body_id ?? "head"}`}>
                    <td><button type="button" className="link" disabled={busy} onClick={() => onOpen(row)}>
                        {mode === "edit" ? row.body_id ? "明細を編集" : "法人情報を編集" : "照会"}</button></td>
                    {SEARCH_COLUMNS.map(({ key }) => {
                        const value = searchDisplayValue(row, key, masters);
                        return <td key={key}>{key === "function_content" && !row.body_id ?
                            <span className="badge neutral">環境情報のみ</span> :
                            ["gyoumu", "function_content", "program_name"].includes(key) ? text(value) : value}</td>;
                    })}
                </tr>)}
                {!result?.rows.length && <tr><td colSpan={13}>{busy ? "Cus一覧DBから検索中です…" :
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
