async function requestResponse(url: string, init?: RequestInit): Promise<Response> {
    let response: Response;
    try { response = await fetch(url, { cache: "no-store", ...init }); }
    catch (error: unknown) {
        if (init?.signal?.aborted) throw error;
        throw new Error("CustomizeManagerのサーバーに接続できません。起動状況を確認して再実行してください。");
    }
    if (!response.ok) {
        const data: unknown = await responseJson(response);
        const message = typeof data === "object" && data !== null && "error" in data && typeof data.error === "string" ?
            data.error : `処理に失敗しました。（HTTP ${response.status}）`;
        const code = typeof data === "object" && data !== null && "code" in data && typeof data.code === "string" ? data.code : null;
        if (response.status === 401 && !url.startsWith("/api/auth/login") && !url.startsWith("/api/auth/session") &&
            typeof window !== "undefined") window.dispatchEvent(new Event(SESSION_INVALID_EVENT));
        throw new ApiError(message, response.status, code);
    }
    return response;
}

async function responseJson(response: Response): Promise<unknown> {
    try { return await response.json(); }
    catch { throw new Error(`サーバーから正しい応答を取得できませんでした。（HTTP ${response.status}）`); }
}

export async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
    const data = await responseJson(await requestResponse(url, init));
    if (data === null || typeof data !== "object") throw new Error("サーバーの応答形式が不正です。");
    return data as T;
}

export async function requestCsv(url: string, init?: RequestInit): Promise<Blob> {
    const response = await requestResponse(url, init);
    if (response.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "text/csv") {
        throw new Error("サーバーから正しいCSV応答を取得できませんでした。");
    }
    return response.blob();
}

export function errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : "処理に失敗しました。再実行してください。";
}
export const SESSION_INVALID_EVENT = "customize-session-invalid";

export class ApiError extends Error {
    readonly status: number;
    readonly code: string | null;
    constructor(message: string, status: number, code: string | null) {
        super(message);
        this.name = "ApiError";
        this.status = status;
        this.code = code;
    }
}

