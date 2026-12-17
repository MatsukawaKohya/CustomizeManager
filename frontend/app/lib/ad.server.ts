import "server-only";
import { AndFilter, Client, EqualityFilter, InvalidCredentialsError, type Entry } from "ldapts";
import { InputError } from "./customizations.ts";

export interface AdIdentity {
    logonId: string;
    name: string;
    mail: string | null;
}

export type AdAuthenticator = (login: { logonId: string; password: string }) => Promise<AdIdentity | null>;

function configuration(environment: Readonly<Record<string, string | undefined>>) {
    const address = environment.CUSTOMIZE_MANAGER_AD_URL?.trim();
    const domain = environment.CUSTOMIZE_MANAGER_AD_DOMAIN?.trim();
    const baseDN = environment.CUSTOMIZE_MANAGER_AD_BASE_DN?.trim();
    const insecure = environment.CUSTOMIZE_MANAGER_AD_ALLOW_INSECURE;
    if (!address || !domain || !baseDN) {
        throw new InputError("AD認証の接続先・ドメイン・検索範囲が未設定です。管理者に確認してください。", 503);
    }
    let url: URL;
    try { url = new URL(address); }
    catch (error: unknown) {
        if (!(error instanceof TypeError)) throw error;
        throw new InputError("AD認証の接続先URLが不正です。管理者に確認してください。", 503);
    }
    if (!["ldap:", "ldaps:"].includes(url.protocol) || !url.hostname || url.username || url.password ||
        (url.pathname !== "" && url.pathname !== "/") || url.search || url.hash ||
        !/^[a-z0-9][a-z0-9_-]{0,14}$/i.test(domain) ||
        baseDN.includes("\0") || (insecure !== undefined && insecure !== "0" && insecure !== "1")) {
        throw new InputError("AD認証の接続設定が不正です。管理者に確認してください。", 503);
    }
    return { address, domain, baseDN, ldaps: url.protocol === "ldaps:", startTLS: url.protocol === "ldap:" && insecure !== "1" };
}

function attribute(entry: Entry, name: string): string | null {
    const value = Object.entries(entry).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];
    if (value === undefined || (Array.isArray(value) && value.length === 0)) return null;
    if (typeof value === "string") return value;
    if (Array.isArray(value) && value.length === 1 && typeof value[0] === "string") return value[0];
    throw new InputError("ADから取得したユーザー情報の形式が不正です。管理者に確認してください。", 503);
}

function unavailable(error: unknown, operation: string): InputError {
    console.error(`[CustomizeManager] AD認証サービスエラー (${operation}): ${error instanceof Error ? error.name : "UnknownError"}`);
    return new InputError("AD認証サービスを利用できません。接続・暗号化・証明書の設定を管理者に確認してください。", 503);
}

export async function authenticateAd(
    login: { logonId: string; password: string }, environment: Readonly<Record<string, string | undefined>> = process.env
): Promise<AdIdentity | null> {
    const settings = configuration(environment);
    if (!/^[a-z0-9_.-]{1,30}$/i.test(login.logonId)) {
        throw new InputError("ADのログオンIDは、ドメインを付けずに入力してください。");
    }
    if (!login.password || !login.password.trim() || login.password.includes("\0")) {
        throw new InputError("ADのパスワードを入力してください。");
    }
    const tlsOptions = { minVersion: "TLSv1.2" as const, rejectUnauthorized: true };
    // ldapts enables implicit TLS whenever tlsOptions is set.
    const client = new Client({
        url: settings.address, timeout: 5000, connectTimeout: 5000, strictDN: false,
        ...(settings.ldaps ? { tlsOptions } : {})
    });
    let operation = settings.startTLS ? "starttls" : "bind";
    try {
        if (settings.startTLS) await client.startTLS(tlsOptions);
        operation = "bind";
        try { await client.bind(`${settings.domain}\\${login.logonId}`, login.password); }
        catch (error: unknown) {
            if (error instanceof InvalidCredentialsError) return null;
            throw error;
        }
        operation = "search";
        const { searchEntries } = await client.search(settings.baseDN, {
            scope: "sub", sizeLimit: 2, timeLimit: 5,
            filter: new AndFilter({ filters: [
                new EqualityFilter({ attribute: "objectCategory", value: "person" }),
                new EqualityFilter({ attribute: "objectClass", value: "user" }),
                new EqualityFilter({ attribute: "sAMAccountName", value: login.logonId })
            ] }),
            attributes: ["sAMAccountName", "displayName", "mail"]
        });
        if (searchEntries.length === 0) return null;
        if (searchEntries.length !== 1) {
            throw new InputError("ADのログオンIDに複数のユーザーが一致しました。管理者に確認してください。", 503);
        }
        const entry = searchEntries[0];
        const logonId = attribute(entry, "sAMAccountName")?.toLowerCase();
        if (!logonId || logonId !== login.logonId.toLowerCase()) return null;
        const name = attribute(entry, "displayName")?.trim() || logonId;
        const mail = attribute(entry, "mail")?.trim() || null;
        if ([...name].length > 100 || name.includes("\0") ||
            (mail !== null && ([...mail].length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)))) {
            throw new InputError("ADの氏名またはメールアドレスが担当者マスタの形式に合いません。管理者に確認してください。", 503);
        }
        return { logonId, name, mail };
    } catch (error: unknown) {
        if (error instanceof InputError) throw error;
        throw unavailable(error, operation);
    } finally {
        try { await client.unbind(); }
        catch (error: unknown) { throw unavailable(error, "unbind"); }
    }
}
