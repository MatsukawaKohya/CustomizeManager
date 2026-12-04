import { createHash, randomBytes } from "node:crypto";
import { createWriteStream } from "node:fs";
import { copyFile, mkdir, mkdtemp, realpath, rename, rm, stat } from "node:fs/promises";
import { once } from "node:events";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";
import {
    copyDeployment, readJson, verifyPackage, writeJson
} from "./files.mjs";
import {
    DEFAULT_HOME, WindowsBackend, assertOwnedTask, iisXml, ownedProcesses,
    settingsAt, smokePackage, startApplication, stopApplication, validateHome, validateSettings
} from "./server.mjs";
import { elevate, windowsOperation } from "./windows.mjs";

export async function operationLock(home) {
    const name = createHash("sha256").update(resolve(home).toLowerCase()).digest("hex").slice(0, 20);
    const server = createServer((socket) => socket.destroy());
    await new Promise((resolveListen, reject) => {
        server.once("error", () => reject(new Error("別の更新・起動・停止処理が動いています。完了後に再実行してください。")));
        server.listen(String.raw`\\.\pipe\CustomizeManagerOperations_${name}`, resolveListen);
    });
    return () => new Promise((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()));
}

export async function updateApplication(source, home, backend, log = () => {}) {
    home = validateHome(home);
    source = resolve(source);
    await verifyPackage(source);
    if (source.toLowerCase() === join(home, "app").toLowerCase()) throw new Error("新しいZIPの展開先からUpdate-App.cmdを実行してください。");
    const markerPath = join(home, "installation.json");
    const marker = await readJson(markerPath, true);
    if (marker && marker.application !== "CustomizeManager") throw new Error("別のアプリの配置先です。更新しません。");
    const app = join(home, "app");
    let previousInfo;
    let appExists = false;
    try { await stat(app); appExists = true; }
    catch (error) { if (error.code !== "ENOENT") throw error; }
    if (appExists) {
        if (!marker) throw new Error("既存のappフォルダーを自動で上書きできません。配置状況を確認してください。");
        previousInfo = await readJson(join(app, "deployment-info.json"));
        if (previousInfo.application !== "CustomizeManager") throw new Error("既存アプリの識別情報が不正です。");
    }
    const envFile = join(home, "config", "app.env");
    try { await stat(envFile); }
    catch (error) { throw new Error("config\\app.envがありません。DB接続設定を一度だけ配置してください。", { cause: error }); }
    for (const folder of ["logs", "runtime", "backups", "iis"]) await mkdir(join(home, folder), { recursive: true });
    const settingsPath = join(home, "config", "server.json");
    let settings = await readJson(settingsPath, true);
    if (settings === null) {
        settings = validateSettings(await readJson(join(source, "server-defaults.json")));
        await writeJson(settingsPath, settings);
    } else validateSettings(settings);
    const task = assertOwnedTask(await backend.task(home, settings), home);
    const wasRunning = task?.state === "Running" || (await ownedProcesses(home)).length > 0;
    const staging = await mkdtemp(join(home, "app-staging-"));
    let backup;
    let promoted = false;
    try {
        log("新しい配布物をコピー・検証します。稼働中のアプリはまだ停止しません。\n");
        await copyDeployment(source, staging);
        await verifyPackage(staging);
        await smokePackage(staging, home, settings);
        if (wasRunning) await stopApplication(home, settings, backend);
        else {
            const { ensurePortFree } = await import("./server.mjs");
            await ensurePortFree(settings.backendPort);
        }
        if (previousInfo) {
            backup = join(home, "backups", `app_${new Date().toISOString().replace(/\D/g, "")}_${randomBytes(3).toString("hex")}`);
            await rename(app, backup);
        }
        await rename(staging, app);
        promoted = true;
        await writeJson(markerPath, { application: "CustomizeManager", version: 1 });
        await backend.configureTask(home, settings);
        await backend.configureIis(home, settings, iisXml(settings.backendPort));
        if (wasRunning) await startApplication(home, settings, backend);
        await copyFile(join(app, "Start-App.cmd"), join(home, "Start-App.cmd"));
        await copyFile(join(app, "Stop-App.cmd"), join(home, "Stop-App.cmd"));
        log(`更新完了。${wasRunning ? "アプリを再起動しました。" : "Start-App.cmdで起動してください。"}\n`);
        return { changed: true, wasRunning, backup };
    } catch (error) {
        log(`更新失敗: ${error.message}\n`);
        if (promoted) {
            try {
                await stopApplication(home, settings, backend);
                const failed = join(home, "backups", `failed_${randomBytes(8).toString("hex")}`);
                await rename(app, failed);
                if (backup) {
                    await rename(backup, app);
                    backup = undefined;
                    await backend.configureTask(home, settings);
                    if (wasRunning) await startApplication(home, settings, backend);
                    log("旧バージョンへ戻しました。\n");
                } else {
                    if (!task) await backend.removeTask(home, settings);
                    log("初回更新のため旧版はありません。失敗した配布物はbackupsに保存しました。\n");
                }
            } catch (rollbackError) {
                throw new Error(`更新と旧版への復元に失敗しました。手動確認が必要です。\n${error.message}\n${rollbackError.message}`,
                    { cause: rollbackError });
            }
        } else if (backup) {
            await rename(backup, app);
            if (wasRunning) await startApplication(home, settings, backend);
            log("旧バージョンへ戻しました。\n");
        } else if (wasRunning && previousInfo && !(await ownedProcesses(home)).length) {
            await startApplication(home, settings, backend);
        }
        throw error;
    } finally {
        if (!promoted) await rm(staging, { recursive: true, force: true });
    }
}

export async function main(args = process.argv.slice(2)) {
    if (process.platform !== "win32") throw new Error("このサーバー操作はWindows用です。");
    const action = args[0];
    if (!["update", "start", "stop"].includes(action)) throw new Error("update・start・stopのいずれかを指定してください。");
    let home = DEFAULT_HOME;
    let interactive = false;
    let elevatedChild = false;
    for (let index = 1; index < args.length; index += 1) {
        if (args[index] === "--home" && args[index + 1]) home = args[++index];
        else if (args[index] === "--interactive") interactive = true;
        else if (args[index] === "--elevated-child") elevatedChild = true;
        else throw new Error("未対応の引数です。");
    }
    home = validateHome(home);
    if (!(await windowsOperation("admin", {})).elevated) {
        if (elevatedChild || !interactive) throw new Error("サーバー管理者として実行してください。");
        const result = await elevate(fileURLToPath(import.meta.url), [...args, "--elevated-child"]);
        if (result !== 0) throw new Error("管理者としてのサーバー操作が失敗しました。");
        return;
    }
    const release = await operationLock(home);
    let stream;
    try {
        await mkdir(join(home, "logs"), { recursive: true });
        stream = createWriteStream(join(home, "logs", `operation_${Date.now()}_${action}.log`), { flags: "wx" });
        await once(stream, "open");
        const log = (message) => { process.stdout.write(message); stream.write(message); };
        log(`${action} を開始します。対象: ${home}\n`);
        const backend = new WindowsBackend();
        if (action === "update") await updateApplication(dirname(dirname(fileURLToPath(import.meta.url))), home, backend, log);
        else {
            const marker = await readJson(join(home, "installation.json"));
            if (marker.application !== "CustomizeManager") throw new Error("先にUpdate-App.cmdでアプリを配置してください。");
            const settings = await settingsAt(home);
            if (action === "start") {
                try {
                    const started = await startApplication(home, settings, backend);
                    log(started ? `起動しました: http://${settings.publicHost}${settings.iisPort === 80 ? "" : `:${settings.iisPort}`}\n` : "既に起動しています。\n");
                } catch (error) {
                    await stopApplication(home, settings, backend);
                    throw error;
                }
            } else {
                log(await stopApplication(home, settings, backend) ? "このアプリを停止しました。Windows・DB・IISは停止していません。\n" : "このアプリは既に停止しています。\n");
            }
        }
    } catch (error) {
        stream?.write(`エラー: ${error.stack ?? error.message}\n`);
        process.stderr.write(`操作に失敗しました: ${error.message}\nログは ${join(home, "logs")} に保存しています。\n`);
        throw error;
    } finally {
        await release();
        if (stream && !stream.destroyed) await new Promise((resolveEnd) => stream.end(resolveEnd));
        if (elevatedChild && interactive && process.stdin.isTTY) {
            const input = createInterface({ input: process.stdin, output: process.stdout });
            try { await input.question("Enterキーで閉じます。"); } finally { input.close(); }
        }
    }
}

if (process.argv[1] && process.argv[1] !== "-" && (await realpath(resolve(process.argv[1]))).toLowerCase() ===
    (await realpath(fileURLToPath(import.meta.url))).toLowerCase()) {
    main().catch((error) => { process.stderr.write(`${error.message}\n`); process.exitCode = 1; });
}
