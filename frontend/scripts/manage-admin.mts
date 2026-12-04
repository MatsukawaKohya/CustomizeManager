import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { getDatabasePool, inTransaction } from "../app/lib/customizations-db.server.ts";
import { createInitialAdministrator, getStaff, lockStaffManagement, setStaffPassword } from "../app/lib/staff-db.server.ts";
import { PASSWORD_MIN, PASSWORD_MAX, parseStaff, passwordValue, staffCode } from "../app/lib/staff.ts";

const database: { pool?: ReturnType<typeof getDatabasePool> } = {};
async function prompt(label: string): Promise<string> {
    const input = createInterface({ input: process.stdin, output: process.stdout });
    try { return await input.question(label); }
    finally { input.close(); }
}

async function secret(label: string): Promise<string> {
    const muted = new Writable({ write(_chunk, _encoding, done) { done(); } });
    const input = createInterface({ input: process.stdin, output: muted, terminal: true });
    const controller = new AbortController();
    input.on("SIGINT", () => controller.abort());
    process.stdout.write(label);
    try { return await input.question("", { signal: controller.signal }); }
    finally { input.close(); process.stdout.write("\n"); }
}

async function main() {
    if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("対話可能なターミナルで実行してください。パスワードの引数・環境変数入力は受け付けません。");
    const reset = process.argv.includes("--reset-password");
    if (process.argv.slice(2).some((argument) => argument !== "--reset-password")) throw new Error("対応していない引数です。");
    const pool = getDatabasePool();
    database.pool = pool;
    if (!reset && (await pool.query("SELECT COUNT(*)::integer AS count FROM public.m_tanto")).rows[0].count !== 0) {
        throw new Error("初回管理者は既に作成されています。担当者マスタまたは npm.cmd run reset-admin-password を使用してください。");
    }
    const enteredCode = (await prompt(reset ? "再設定する管理者の担当者コード: " : "担当者コード（未入力で自動採番）: ")).trim();
    const code = reset || enteredCode ? staffCode(enteredCode) : "";
    const logon = reset ? "" : (await prompt("ログオンID [admin]: ")).trim() || "admin";
    const name = reset ? "" : (await prompt("担当者名 [初期管理者]: ")).trim() || "初期管理者";
    process.stdout.write(`パスワードは${PASSWORD_MIN}〜${PASSWORD_MAX}文字です。入力内容は表示されません。\n`);
    const password = passwordValue(await secret("新しいパスワード: "));
    if (password !== passwordValue(await secret("確認用パスワード: "))) throw new Error("パスワードが一致しません。変更していません。");
    if (reset) {
        await inTransaction(async (client) => {
            await lockStaffManagement(client);
            const row = await getStaff(code, client, true);
            if (row.role !== "admin") throw new Error("このコマンドは管理者のパスワード再設定専用です。");
            await setStaffPassword(client, code, password, code, true, row.version);
        });
        process.stdout.write("管理者パスワードを再設定しました。次回ログイン時に本人による変更が必要です。\n");
    } else {
        const today = (await pool.query<{ today: string }>("SELECT CURRENT_DATE::text AS today")).rows[0].today;
        const input = parseStaff({
            tanto_code: code, logon_id: logon, tanto_name: name, valid_from: today, valid_until: null,
            role: "admin", del_flg: "0", password, passwordConfirm: password
        }, true);
        const administrator = await inTransaction((client) => createInitialAdministrator(client, input));
        process.stdout.write(`初回管理者を作成しました。担当者コード: ${administrator.tanto_code}　ログオンID: ${administrator.logon_id}\n`);
    }
}

try { await main(); }
catch (error: unknown) {
    process.stderr.write(`${error instanceof Error ? error.message : "管理者の登録・再設定に失敗しました。"}\n`);
    process.exitCode = 1;
} finally { if (database.pool) await database.pool.end(); }
