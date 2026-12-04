import { displayValue, type MasterRow, type SearchResult, type SearchRow } from "../lib/customizations";

export function CorporationTable({ result, mode, busy, failed, masters, onOpen, onPage }: {
    result: SearchResult | null; mode: "edit" | "view"; busy: boolean; failed: boolean; masters: MasterRow[];
    onOpen: (row: SearchRow) => void; onPage: (page: number) => void;
}) {
    const total = result?.total ?? 0;
    const pages = result ? Math.max(1, Math.ceil(total / result.pageSize)) : 1;
    const text = (value: string | null) => <span className="cellText" title={value ?? undefined}>{value || "－"}</span>;
    return (
        <div className="panel" aria-busy={busy}>
            <div className="tableWrap"><table>
                <caption className="sr-only">カスタマイズ検索結果</caption>
                <thead><tr>{["操作", "製品区分", "法人識別子", "法人名", "法人区分", "会計年度", "一覧項番",
                    "プロジェクトコード", "業務", "機能内容", "プログラム", "機能種別", "ステータス"].map((label) =>
                    <th key={label} scope="col">{label}</th>)}</tr></thead>
                <tbody>{result?.rows.map((row) => <tr key={`${row.product_kbn}:${row.houzin_id}:${row.body_id ?? "head"}`}>
                    <td><button type="button" className="link" disabled={busy} onClick={() => onOpen(row)}>
                        {mode === "edit" ? "編集" : "照会"}</button></td>
                    <td>{displayValue(row.product_kbn, { label: "", master: "0002" }, masters)}</td>
                    <td>{row.houzin_id}</td><td>{row.houzin_name}</td>
                    <td>{displayValue(row.houzin_type_kbn, { label: "", master: "0001" }, masters)}</td>
                    <td>{row.fiscal_year || "－"}</td><td>{row.customize_no || "－"}</td>
                    <td>{row.project_code || "－"}</td><td>{text(row.gyoumu)}</td>
                    <td>{row.body_id ? text(row.function_content) : <span className="badge neutral">環境情報のみ</span>}</td>
                    <td>{text(row.program_name)}</td><td>{row.function_type || "－"}</td><td>{row.status || "－"}</td>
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
