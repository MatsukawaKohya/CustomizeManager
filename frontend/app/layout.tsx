import type { Metadata } from "next";
import { ThemeProvider } from "./components/theme-control";
import "./globals.css";

export const metadata: Metadata = {
    title: "GrowOne財務会計 カスタマイズ照会システム",
    description:
        "法人の環境情報とカスタマイズ情報を照会し、区分マスターで許可した項目を更新する社内向け画面。"
};

export default function RootLayout({ children }: LayoutProps<"/">) {
    return (
        <html
            lang="ja"
            className="h-full antialiased"
        >
            <body className="min-h-full flex flex-col">
                <ThemeProvider>{children}</ThemeProvider>
            </body>
        </html>
    );
}
