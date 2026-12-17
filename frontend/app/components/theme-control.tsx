"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

type Theme = "light" | "dark";
type ThemeContextValue = {
    theme: Theme;
    storageWarning: boolean;
    toggleTheme: () => void;
};

const THEME_STORAGE_KEY = "customize-manager-theme";
const ThemeContext = createContext<ThemeContextValue | null>(null);

function applyStoredTheme(value: string | null): Theme {
    if (value === "dark" || value === "light") {
        document.documentElement.dataset.theme = value;
        return value;
    }
    delete document.documentElement.dataset.theme;
    return "light";
}

export function ThemeProvider({ children }: { children: ReactNode }) {
    const [theme, setTheme] = useState<Theme>("light");
    const [storageWarning, setStorageWarning] = useState(false);

    useEffect(() => {
        function synchronizeTheme() {
            try {
                setTheme(applyStoredTheme(window.localStorage.getItem(THEME_STORAGE_KEY)));
                setStorageWarning(false);
            } catch {
                setStorageWarning(true);
            }
        }

        function handleStorage(event: StorageEvent) {
            if (event.key === THEME_STORAGE_KEY || event.key === null) synchronizeTheme();
        }

        synchronizeTheme();
        window.addEventListener("storage", handleStorage);
        return () => window.removeEventListener("storage", handleStorage);
    }, []);

    function toggleTheme() {
        const nextTheme = theme === "dark" ? "light" : "dark";
        document.documentElement.dataset.theme = nextTheme;
        setTheme(nextTheme);
        try {
            window.localStorage.setItem(THEME_STORAGE_KEY, nextTheme);
            setStorageWarning(false);
        } catch {
            setStorageWarning(true);
        }
    }

    return <ThemeContext.Provider value={{ theme, storageWarning, toggleTheme }}>{children}</ThemeContext.Provider>;
}

export function ThemeToggle() {
    const context = useContext(ThemeContext);
    if (!context) throw new Error("ThemeToggle must be used within ThemeProvider.");

    return <div className="themeControl">
        <button className="btn secondary compactButton themeToggle" type="button"
            aria-label={context.theme === "dark" ? "ライトテーマに切り替え" : "ダークテーマに切り替え"}
            onClick={context.toggleTheme}>
            {context.theme === "dark" ? "☀ ライトテーマ" : "☾ ダークテーマ"}
        </button>
        {context.storageWarning && <span className="sub themeNotice" role="status">
            テーマ設定を保存できません。この画面でのみ切り替わります。
        </span>}
    </div>;
}
