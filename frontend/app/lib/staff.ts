import { InputError, objectInput } from "./customizations.ts";

export type StaffRole = "admin" | "editor" | "viewer";
export type AuthProvider = "local" | "ad";
export const AUTH_PROVIDER_NAMES: Record<AuthProvider, string> = { local: "ローカル", ad: "AD" };
export const ROLE_NAMES: Record<StaffRole, string> = { admin: "管理者", editor: "編集者", viewer: "閲覧者" };
export const SESSION_SECONDS = 8 * 60 * 60;
export const PASSWORD_MIN = 5;
export const PASSWORD_MAX = 128;
export const MAX_LOGIN_FAILURES = 5;

export interface SessionUser {
    tanto_code: string;
    logon_id: string;
    tanto_name: string;
    role: StaffRole;
    auth_provider: AuthProvider;
    password_change_required: boolean;
    session_expires_at?: string;
}

export interface StaffRow extends SessionUser {
    tanto_name_kana: string | null;
    mail_address: string | null;
    contact: string | null;
    remarks: string | null;
    valid_from: string;
    valid_until: string | null;
    del_flg: "0" | "1";
    version: string;
    locked_until: string | null;
    login_locked: boolean;
    last_login_at: string | null;
    ins_date: string;
    ins_user: string;
    upd_date: string | null;
    upd_user: string | null;
}

export interface StaffInput {
    tanto_code: string;
    logon_id: string;
    tanto_name: string;
    tanto_name_kana: string | null;
    mail_address: string | null;
    contact: string | null;
    remarks: string | null;
    valid_from: string;
    valid_until: string | null;
    role: StaffRole;
    del_flg: "0" | "1";
    version: string | null;
    password: string | null;
}

export class AuthError extends InputError {
    readonly code: "UNAUTHENTICATED" | "FORBIDDEN" | "PASSWORD_CHANGE_REQUIRED";
    constructor(message: string, code: AuthError["code"], status: number) {
        super(message, status);
        this.name = "AuthError";
        this.code = code;
    }
}

export function canEdit(user: SessionUser): boolean {
    return user.role === "admin" || user.role === "editor";
}

export function requireRole(user: SessionUser, roles: readonly StaffRole[]) {
    if (!roles.includes(user.role)) throw new AuthError("この操作を行う権限がありません。", "FORBIDDEN", 403);
}

function only(value: Record<string, unknown>, keys: readonly string[]) {
    if (Object.keys(value).some((key) => !keys.includes(key))) throw new InputError("許可されていない入力項目が含まれています。");
}

function text(value: unknown, label: string, maximum: number): string {
    if (typeof value !== "string" || [...value].length > maximum || value.includes("\0")) {
        throw new InputError(`${label}の形式または文字数を確認してください。`);
    }
    return value;
}

function optional(value: unknown, label: string, maximum: number): string | null {
    if (value === null || value === undefined || value === "") return null;
    const result = text(value, label, maximum).trim();
    return result || null;
}

function role(value: unknown): StaffRole {
    if (value !== "admin" && value !== "editor" && value !== "viewer") throw new InputError("権限を選択してください。");
    return value;
}

function dateValue(value: unknown, label: string): string {
    const result = text(value, label, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || Number.isNaN(Date.parse(result)) ||
        new Date(result).toISOString().slice(0, 10) !== result) {
        throw new InputError(`${label}は正しい日付で入力してください。`);
    }
    return result;
}

export function passwordValue(value: unknown, setting = true): string {
    const raw = text(value, "パスワード", PASSWORD_MAX * 2);
    if (/[\uD800-\uDFFF]/u.test(raw)) throw new InputError("パスワードに使用できない文字が含まれています。");
    const password = raw.normalize("NFC");
    const length = [...password].length;
    if (length < (setting ? PASSWORD_MIN : 1) || length > PASSWORD_MAX || !password.trim()) {
        throw new InputError(setting ? `パスワードは${PASSWORD_MIN}〜${PASSWORD_MAX}文字で入力してください。` : "パスワードを入力してください。");
    }
    return password;
}

function passwordPair(value: Record<string, unknown>): string {
    const password = passwordValue(value.password);
    if (password !== passwordValue(value.passwordConfirm)) throw new InputError("確認用パスワードが一致しません。");
    return password;
}

export function parseLogin(value: unknown): { logonId: string; password: string } {
    const input = objectInput(value);
    only(input, ["logonId", "password"]);
    const logonId = text(input.logonId, "ログオンID", 30).trim().toLowerCase();
    if (!/^[a-z0-9_.@-]+$/.test(logonId)) throw new InputError("ログオンIDを入力してください。");
    const password = text(input.password, "パスワード", PASSWORD_MAX * 2);
    passwordValue(password, false);
    return { logonId, password };
}

export function staffVersion(value: unknown): string {
    const result = text(value, "更新確認情報", 19);
    if (!/^[1-9]\d*$/.test(result) || BigInt(result) > BigInt("9223372036854775807")) {
        throw new InputError("担当者を再取得してから操作してください。");
    }
    return result;
}

export function staffCode(value: unknown): string {
    const code = text(value, "担当者コード", 10).trim();
    if (!/^[A-Za-z0-9_-]+$/.test(code)) throw new InputError("担当者コードは10文字以内の半角英数字・ハイフン・アンダースコアで入力してください。");
    return code;
}

export function parseStaff(value: unknown, creating: boolean): StaffInput {
    const input = objectInput(value);
    const fields = ["tanto_code", "logon_id", "tanto_name", "tanto_name_kana", "mail_address", "contact", "remarks",
        "valid_from", "valid_until", "role", "del_flg", "version"];
    only(input, creating ? [...fields, "password", "passwordConfirm"] : fields);
    const logonId = text(input.logon_id, "ログオンID", 30).trim().toLowerCase();
    if (!/^[a-z0-9_.@-]+$/.test(logonId)) throw new InputError("ログオンIDは30文字以内の半角英数字・記号（_.@-）で入力してください。");
    const name = text(input.tanto_name, "担当者名", 100).trim();
    if (!name) throw new InputError("担当者名を入力してください。");
    const mail = optional(input.mail_address, "メールアドレス", 254);
    if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) throw new InputError("メールアドレスの形式を確認してください。");
    const from = dateValue(input.valid_from, "有効期間開始日");
    const until = input.valid_until === null || input.valid_until === "" || input.valid_until === undefined ?
        null : dateValue(input.valid_until, "有効期間終了日");
    if (until !== null && until < from) throw new InputError("有効期間終了日は開始日以降にしてください。");
    if (input.del_flg !== "0" && input.del_flg !== "1") throw new InputError("状態を選択してください。");
    const code = optional(input.tanto_code, "担当者コード", 10);
    return {
        tanto_code: creating && code === null ? "" : staffCode(code), logon_id: logonId, tanto_name: name,
        tanto_name_kana: optional(input.tanto_name_kana, "担当者名（カナ）", 100),
        mail_address: mail, contact: optional(input.contact, "連絡先", 200),
        remarks: optional(input.remarks, "備考", 1000), valid_from: from, valid_until: until,
        role: role(input.role), del_flg: input.del_flg,
        version: creating ? null : staffVersion(input.version), password: creating ? passwordPair(input) : null
    };
}

export function parseStaffAction(value: unknown, action: "password" | "unlock") {
    const input = objectInput(value);
    only(input, action === "password" ? ["tanto_code", "version", "password", "passwordConfirm"] : ["tanto_code", "version"]);
    return { code: staffCode(input.tanto_code), version: staffVersion(input.version),
        password: action === "password" ? passwordPair(input) : null };
}

export function parsePasswordChange(value: unknown) {
    const input = objectInput(value);
    only(input, ["currentPassword", "password", "passwordConfirm"]);
    return { currentPassword: passwordValue(input.currentPassword, false), password: passwordPair(input) };
}
