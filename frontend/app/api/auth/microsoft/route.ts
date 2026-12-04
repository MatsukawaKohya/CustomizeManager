import { json } from "../../../lib/api.server";

export function GET() {
    return json({ error: "Microsoft認証は準備中です。現在は担当者マスタのログオンID・パスワードでログインしてください。", code: "MICROSOFT_AUTH_NOT_CONFIGURED" }, 501);
}
