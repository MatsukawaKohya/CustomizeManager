import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
    title: "財務会計システム カスタマイズ照会システム",
    description:
        "法人の環境情報とカスタマイズ情報を照会し、FSEメンテナンス項目を更新する社内向け画面。"
};

export default function RootLayout({ children }: LayoutProps<"/">) {
    return (
        <html
            lang="ja"
            className="h-full antialiased"
        >
            <body className="min-h-full flex flex-col">{children}</body>
        </html>
    );
}
