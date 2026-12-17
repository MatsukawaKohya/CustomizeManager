import "server-only";
import { NextRequest, NextResponse } from "next/server";
import { unstable_rethrow } from "next/navigation";
import { InputError, validateWriteOrigin } from "./customizations";
import { DatabaseConfigurationError } from "./customizations-db.server";
import { SESSION_COOKIE, requireSession } from "./auth.server.ts";
import { AuthError, SESSION_SECONDS, type StaffRole } from "./staff.ts";
import type { PoolClient } from "pg";
import { transportPolicy } from "./transport";

const headers = { "Cache-Control": "no-store" };

export function json(data: unknown, status = 200) {
    return NextResponse.json(data, { status, headers });
}

export function apiFailure(error: unknown) {
    unstable_rethrow(error);
    if (error instanceof InputError) return json({
        error: error.message, ...(error instanceof AuthError ? { code: error.code } : {})
    }, error.status);
    if (error instanceof SyntaxError) return json({ error: "JSONの形式が不正です。" }, 400);
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
    if (code === "23505") return json({ error: "同じコードのデータがすでに登録されています。再取得してください。" }, 409);
    console.error(`[CustomizeManager] API処理失敗: ${error instanceof Error ? error.name : "UnknownError"} ${code}`);
    const message = error instanceof DatabaseConfigurationError ? error.message :
        code === "42P01" ? "必要なDBテーブルがありません。履歴・担当者・認証用テーブル追加SQLの適用状況を確認してください。" :
        code === "42703" ? "DBの項目定義が旧版です。基本設計対応・AD認証追加SQLの適用状況を確認してください。" :
        code === "55P03" ? "ほかの操作がデータを更新中です。少し待ってから再実行してください。" :
        "Cus一覧DBの処理に失敗しました。接続設定・ネットワークを確認して再実行してください。";
    return json({ error: message }, 503);
}

export async function mutationInput(request: NextRequest, maximumBytes = 512 * 1024): Promise<unknown> {
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
        throw new InputError("JSON形式で送信してください。", 415);
    }
    // NextRequest normalizes numeric loopback URLs to localhost; Host retains the browser's authority.
    validateWriteOrigin(request.headers.get("origin"), request.headers.get("host"),
        request.nextUrl.protocol, request.headers.get("sec-fetch-site"));
    if (Number(request.headers.get("content-length")) > maximumBytes) throw new InputError("送信するデータが大きすぎます。", 413);
    if (!request.body) throw new InputError("JSONを送信してください。");
    const reader = request.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const parts: string[] = [];
    let size = 0;
    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            size += value.byteLength;
            if (size > maximumBytes) {
                await reader.cancel();
                throw new InputError("送信するデータが大きすぎます。", 413);
            }
            parts.push(decoder.decode(value, { stream: true }));
        }
        parts.push(decoder.decode());
    } catch (error: unknown) {
        if (error instanceof TypeError) throw new InputError("文字コードまたは送信データの形式が不正です。");
        throw error;
    } finally { reader.releaseLock(); }
    return JSON.parse(parts.join(""));
}

export function sessionToken(request: NextRequest): string | null {
    return request.cookies.get(SESSION_COOKIE)?.value ?? null;
}

export function requireApiUser(request: NextRequest, roles: readonly StaffRole[] = ["admin", "editor", "viewer"],
    client?: PoolClient, lock = false) {
    return requireSession(sessionToken(request), roles, client, { lock });
}

export function requireCredentialTransport(request: NextRequest) {
    const policy = transportPolicy(process.env.NODE_ENV === "production", process.env.CUSTOMIZE_MANAGER_ALLOW_HTTP);
    if (!policy.allowHttp && request.nextUrl.protocol !== "https:") {
        throw new InputError("本番環境のログイン・パスワード操作にはHTTPSが必要です。", 403);
    }
}

export function setSessionCookie(response: NextResponse, token: string, expires: Date) {
    response.cookies.set(SESSION_COOKIE, token, {
        httpOnly: true, secure: transportPolicy(process.env.NODE_ENV === "production", process.env.CUSTOMIZE_MANAGER_ALLOW_HTTP).secureCookie, sameSite: "lax",
        path: "/", maxAge: SESSION_SECONDS, expires
    });
    return response;
}

export function clearSessionCookie(response: NextResponse) {
    response.cookies.set(SESSION_COOKIE, "", {
        httpOnly: true, secure: transportPolicy(process.env.NODE_ENV === "production", process.env.CUSTOMIZE_MANAGER_ALLOW_HTTP).secureCookie, sameSite: "lax", path: "/", maxAge: 0
    });
    return response;
}
