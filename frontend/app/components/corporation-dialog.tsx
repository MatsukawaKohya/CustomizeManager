import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
    displayValue, normalizeSearch,
    type CorporationOption, type Metadata
} from "../lib/customizations";

export function Modal({ title, children, busy = false, onClose }: {
    title: string; children: ReactNode; busy?: boolean; onClose: () => void;
}) {
    const ref = useRef<HTMLDialogElement>(null);
    const titleId = useId();
    useEffect(() => {
        const dialog = ref.current;
        if (!dialog) return;
        const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        const previousOverflow = document.body.style.overflow;
        dialog.showModal();
        document.body.style.overflow = "hidden";
        dialog.querySelector<HTMLElement>("[data-initial-focus]")?.focus();
        return () => {
            dialog.close();
            document.body.style.overflow = previousOverflow;
            if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
        };
    }, []);
    return (
        <dialog ref={ref} className="modal" aria-labelledby={titleId}
            onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
            <div className="head">
                <h3 id={titleId}>{title}</h3>
                <button className="btn secondary" type="button" disabled={busy} onClick={onClose}>閉じる</button>
            </div>
            {children}
        </dialog>
    );
}

export function CorporationPicker({ metadata, product, onSelect, onClose }: {
    metadata: Metadata; product: string;
    onSelect: (corporation: CorporationOption) => void; onClose: () => void;
}) {
    const [identifier, setIdentifier] = useState("");
    const [name, setName] = useState("");
    const [applied, setApplied] = useState({ identifier: "", name: "" });
    const rows = metadata.corporations.filter((row) =>
        (!product || row.product_kbn === product) &&
        normalizeSearch(row.houzin_id).includes(normalizeSearch(applied.identifier)) &&
        normalizeSearch(row.houzin_name).includes(normalizeSearch(applied.name))
    );
    return (
        <Modal title="法人識別子マスタ検索" onClose={onClose}>
            <p className="sub">法人識別子または法人名で検索し、製品区分を確認して選択します。</p>
            <form className="modalSearch" onSubmit={(event) => {
                event.preventDefault(); setApplied({ identifier, name });
            }}>
                <div><label htmlFor="popup-id">法人識別子</label><input id="popup-id" data-initial-focus
                    value={identifier} onChange={(event) => setIdentifier(event.target.value)} /></div>
                <div><label htmlFor="popup-name">法人名</label><input id="popup-name"
                    value={name} onChange={(event) => setName(event.target.value)} /></div>
                <button className="btn primary">検索</button>
            </form>
            <p className="sub" role="status">{rows.length}件</p>
            <div className="tableWrap popupTable"><table>
                <caption className="sr-only">法人識別子の検索結果</caption>
                <thead><tr><th>選択</th><th>製品区分</th><th>法人識別子</th><th>法人名</th><th>法人区分</th></tr></thead>
                <tbody>{rows.map((row) => <tr key={`${row.product_kbn}:${row.houzin_id}`}>
                    <td><button className="link" type="button" aria-label={`${row.product_kbn === "001" ? "国公立版" : "私学版"} ${row.houzin_name}を選択`}
                        onClick={() => onSelect(row)}>選択</button></td>
                    <td>{displayValue(row.product_kbn, { label: "製品区分", master: "001" }, metadata.masters)}</td>
                    <td>{row.houzin_id}</td><td>{row.houzin_name}</td>
                    <td>{displayValue(row.houzin_type_kbn, { label: "法人区分", master: "002" }, metadata.masters)}</td>
                </tr>)}
                {!rows.length && <tr><td colSpan={5}>条件に一致する法人がありません。</td></tr>}
                </tbody>
            </table></div>
        </Modal>
    );
}
