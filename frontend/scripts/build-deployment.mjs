import { createHash, randomBytes } from "node:crypto";
import { spawn } from "node:child_process";
import { createWriteStream, constants } from "node:fs";
import { copyFile, link, mkdir, mkdtemp, readFile, realpath, rm, stat, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { Agent, get } from "node:http";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import {
    copyDeployment as copyFiles, inventory as fileInventory, isEnvironmentFile, verifyInventory, writeManifest
} from "../deployment/operations/files.mjs";
export { isEnvironmentFile, verifyInventory };

const frontend = dirname(dirname(fileURLToPath(import.meta.url)));
const workspace = dirname(frontend);
const powershell = join(process.env.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const children = new Set();
let cancelled = false;
let logStream;

function output(text) {
    process.stdout.write(text);
    logStream?.write(text);
}

function checkCancelled() {
    if (cancelled) throw new Error("配布ZIPの作成を中断しました。");
}

export async function acquireBuildLock(directory) {
    const key = createHash("sha256").update(resolve(directory).toLowerCase()).digest("hex").slice(0, 20);
    const server = createServer((socket) => socket.destroy());
    await new Promise((resolveLock, reject) => {
        server.once("error", (error) => reject(new Error(
            `配布処理の排他制御に失敗しました。別の作成処理が動いていないか確認してください。（${error.code}）`,
            { cause: error }
        )));
        server.listen(String.raw`\\.\pipe\CustomizeManagerDeployment_${key}`, resolveLock);
    });
    return () => new Promise((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()));
}

async function stopChild(child) {
    if (!child.pid || child.exitCode !== null || child.signalCode !== null) return;
    // Limit termination to this command's own process tree; other Node/IIS processes are untouched.
    const code = String.raw`
$ErrorActionPreference = 'Stop'
$rootId = [int]$env:CM_CHILD_PID
$root = Get-CimInstance Win32_Process -Filter "ProcessId = $rootId"
if ($null -ne $root -and $root.ParentProcessId -eq [int]$env:CM_PARENT_PID) {
    $all = @(Get-CimInstance Win32_Process)
    $ids = [System.Collections.Generic.List[int]]::new()
    $ids.Add($rootId)
    for ($i = 0; $i -lt $ids.Count; $i++) {
        foreach ($item in $all) {
            if ($item.ParentProcessId -eq $ids[$i] -and -not $ids.Contains([int]$item.ProcessId)) {
                $ids.Add([int]$item.ProcessId)
            }
        }
    }
    for ($i = $ids.Count - 1; $i -ge 0; $i--) {
        try { Stop-Process -Id $ids[$i] -Force -ErrorAction Stop }
        catch {
            if ($_.CategoryInfo.Category -ne 'ObjectNotFound') { throw }
        }
    }
}`;
    await new Promise((resolveStop, reject) => {
        const stopper = spawn(powershell, ["-NoProfile", "-NonInteractive", "-Command", code], {
            windowsHide: true,
            env: { ...process.env, CM_CHILD_PID: String(child.pid), CM_PARENT_PID: String(process.pid) },
            stdio: ["ignore", "ignore", "pipe"]
        });
        let errors = "";
        stopper.stderr.on("data", (chunk) => { errors += chunk; });
        stopper.once("error", reject);
        stopper.once("close", (code) => code === 0 ? resolveStop() : reject(new Error(`検証用プロセスを停止できませんでした。${errors}`)));
    });
    if (child.exitCode === null && child.signalCode === null) {
        await Promise.race([
            new Promise((resolveExit) => child.once("close", resolveExit)),
            delay(10000, undefined, { ref: false }).then(() => { throw new Error("検証用プロセスの終了を確認できませんでした。"); })
        ]);
    }
}

function startChild(command, args, options = {}) {
    checkCancelled();
    const child = spawn(command, args, {
        cwd: frontend, windowsHide: true, stdio: ["ignore", "pipe", "pipe"], ...options
    });
    children.add(child);
    child.stdout.on("data", (chunk) => output(chunk));
    child.stderr.on("data", (chunk) => output(chunk));
    child.once("close", () => children.delete(child));
    return child;
}

async function runCommand(command, args, options) {
    const child = startChild(command, args, options);
    await new Promise((resolveExit, reject) => {
        child.once("error", reject);
        child.once("close", (code, signal) => code === 0 ? resolveExit() :
            reject(new Error(`コマンドが失敗しました。（終了コード ${code ?? signal}）`)));
    });
    checkCancelled();
}

export async function copyDeployment(source, destination) {
    await copyFiles(source, destination, checkCancelled);
}

export async function inventory(directory) {
    return fileInventory(directory, checkCancelled);
}

export async function zipRoundTrip(payload, archive, extracted) {
    await runCommand(powershell, ["-NoProfile", "-NonInteractive", "-Command", String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory(
    $env:CM_PAYLOAD, $env:CM_ARCHIVE,
    [System.IO.Compression.CompressionLevel]::Optimal, $false
)
[System.IO.Compression.ZipFile]::ExtractToDirectory($env:CM_ARCHIVE, $env:CM_EXTRACTED)
`], { env: { ...process.env, CM_PAYLOAD: payload, CM_ARCHIVE: archive, CM_EXTRACTED: extracted } });
}

export async function addServerSetupGuide(repository, payload) {
    await copyFile(join(repository, "README-server.md"), join(payload, "README-server-setup.md"));
}

async function localGet(url) {
    // Smoke-test requests stay on loopback, even when a corporate proxy is configured.
    const agent = new Agent({ keepAlive: false, proxyEnv: {} });
    try {
        return await new Promise((resolveResponse, reject) => {
            const request = get(url, { agent }, (response) => {
                const chunks = [];
                response.on("data", (chunk) => chunks.push(chunk));
                response.once("error", reject);
                response.once("end", () => resolveResponse({
                    status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks)
                }));
            });
            request.setTimeout(10000, () => request.destroy(new Error("検証用HTTP要求がタイムアウトしました。")));
            request.once("error", reject);
        });
    } finally { agent.destroy(); }
}

export async function verifyRunningServer(base) {
    const page = await localGet(`${base}/`);
    if (page.status !== 200 || !page.body.toString("utf8").includes('id="login-user"')) {
        throw new Error("展開したアプリのログイン画面を取得できませんでした。");
    }
    const assets = [...new Set([...page.body.toString("utf8").matchAll(/(?:src|href)="([^"]+)"/g)]
        .map((match) => match[1].replaceAll("&amp;", "&"))
        .filter((url) => url.startsWith("/_next/static/")))];
    if (!assets.some((url) => /\.js(?:\?|$)/.test(url)) || !assets.some((url) => /\.css(?:\?|$)/.test(url))) {
        throw new Error("画面に必要なJavaScript・CSSを検出できませんでした。");
    }
    for (const asset of assets) {
        const response = await localGet(`${base}${asset}`);
        const type = response.headers["content-type"] ?? "";
        const correctType = /\.css(?:\?|$)/.test(asset) ? type.includes("text/css") :
            /\.js(?:\?|$)/.test(asset) ? type.includes("javascript") : true;
        if (response.status !== 200 || response.body.length === 0 || !correctType) {
            throw new Error(`配布用の画面資材を取得できませんでした: ${asset}`);
        }
    }
    const session = await localGet(`${base}/api/auth/session`);
    if (session.status !== 200 || JSON.parse(session.body.toString("utf8")).user !== null) {
        throw new Error("未ログイン時のセッションAPIの検証に失敗しました。");
    }
    const protectedData = await localGet(`${base}/api/metadata`);
    if (protectedData.status !== 401) throw new Error("未認証のデータ取得が拒否されませんでした。");
    return assets.length;
}

async function availablePort() {
    const server = createServer();
    await new Promise((resolveListen, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolveListen);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("検証用ポートを取得できませんでした。");
    const port = address.port;
    await new Promise((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()));
    return port;
}

async function smokeTest(extracted) {
    const port = await availablePort();
    const envFile = join(workspace, "backend", ".env");
    const args = [];
    try {
        await stat(envFile);
        args.push(`--env-file=${envFile}`);
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
    }
    args.push(join(extracted, "server.js"));
    const child = startChild(process.execPath, args, {
        cwd: extracted,
        env: { ...process.env, NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: String(port),
            CUSTOMIZE_MANAGER_ALLOW_HTTP: "1", NEXT_TELEMETRY_DISABLED: "1" }
    });
    let spawnError;
    child.once("error", (error) => { spawnError = error; });
    const base = `http://127.0.0.1:${port}`;
    try {
        const deadline = Date.now() + 60000;
        let ready = false;
        while (Date.now() < deadline) {
            checkCancelled();
            if (spawnError) throw spawnError;
            if (child.exitCode !== null || child.signalCode !== null) throw new Error("検証用アプリが起動前に終了しました。");
            try {
                const response = await localGet(`${base}/`);
                if (response.status !== 200) throw new Error(`検証用アプリがHTTP ${response.status}を返しました。`);
                ready = true;
                break;
            } catch (error) {
                if (error.code !== "ECONNREFUSED" && error.code !== "ECONNRESET") throw error;
                await delay(250);
            }
        }
        if (!ready) throw new Error("検証用アプリの起動を60秒以内に確認できませんでした。");
        return await verifyRunningServer(base);
    } finally { await stopChild(child); }
}

export async function main() {
    if (process.platform !== "win32") throw new Error("この配布コマンドはWindows用です。");
    const [major, minor] = process.versions.node.split(".").map(Number);
    if (major < 22 || (major === 22 && minor < 18)) throw new Error("Node.js 22.18以上を使用してください。");
    const releaseLock = await acquireBuildLock(frontend);
    let stage;
    let partial;
    let published;
    const cancel = () => {
        cancelled = true;
        for (const child of children) {
            void stopChild(child).catch((error) => output(`プロセス停止エラー: ${error.message}\n`));
        }
    };
    process.on("SIGINT", cancel);
    process.on("SIGTERM", cancel);
    try {
        const outputs = join(workspace, "output", "deployments");
        await mkdir(outputs, { recursive: true });
        const stamp = new Date().toISOString().replace(/\D/g, "").slice(0, 14);
        const name = `CustomizeManager_${stamp}_${randomBytes(3).toString("hex")}`;
        logStream = createWriteStream(join(outputs, `${name}.log`), { flags: "wx" });
        logStream.on("error", (error) => { process.stderr.write(`ログ保存エラー: ${error.message}\n`); cancelled = true; });
        await once(logStream, "open");
        output(`配布ZIP作成を開始します。Node.js ${process.version} / ${process.arch}\n`);
        output("[1/5] 本番ビルド\n");
        const npmCli = process.env.npm_execpath ?? join(dirname(process.execPath), "node_modules", "npm", "bin", "npm-cli.js");
        await stat(npmCli);
        await runCommand(process.execPath, [npmCli, "run", "build"]);
        const buildId = (await readFile(join(frontend, ".next", "BUILD_ID"), "utf8")).trim();
        stage = await mkdtemp(join(tmpdir(), "CustomizeManager-deployment-"));
        const payload = join(stage, "payload");
        output("[2/5] 配布ファイルのコピー（リンクの実体化・接続設定の除外）\n");
        await copyDeployment(join(frontend, ".next", "standalone"), payload);
        await copyDeployment(join(frontend, "public"), join(payload, "public"));
        await copyDeployment(join(frontend, ".next", "static"), join(payload, ".next", "static"));
        await copyDeployment(join(frontend, "deployment"), payload);
        await addServerSetupGuide(workspace, payload);
        if ((await readFile(join(frontend, ".next", "BUILD_ID"), "utf8")).trim() !== buildId) {
            throw new Error("コピー中に別のビルドが行われました。再実行してください。");
        }
        await stat(join(payload, "server.js"));
        const next = JSON.parse(await readFile(join(frontend, "node_modules", "next", "package.json"), "utf8"));
        await writeFile(join(payload, "deployment-info.json"), JSON.stringify({
            application: "CustomizeManager", builtAt: new Date().toISOString(), buildId,
            nodeVersion: process.version, nodeMajor: major, platform: process.platform, architecture: process.arch,
            nextVersion: next.version
        }, null, 2), "utf8");
        await writeManifest(payload);
        const expected = await inventory(payload);
        const archive = join(stage, `${name}.zip`);
        const extracted = join(stage, "verified");
        output("[3/5] ZIP作成・別フォルダーへ展開・全ファイルのハッシュ照合\n");
        await zipRoundTrip(payload, archive, extracted);
        verifyInventory(expected, await inventory(extracted));
        output("[4/5] 展開後の起動・画面資材・認証API確認（保存操作なし）\n");
        const assets = await smokeTest(extracted);
        checkCancelled();
        output("[5/5] 検証済みZIPの出力\n");
        const destination = join(outputs, `${name}.zip`);
        partial = `${destination}.partial`;
        await copyFile(archive, partial, constants.COPYFILE_EXCL);
        checkCancelled();
        await link(partial, destination);
        published = destination;
        await rm(partial, { force: true });
        partial = undefined;
        output(`完了: ${destination}\n検証済み: ${expected.length}ファイル、画面資材${assets}件。DBデータの変更は行っていません。\n`);
        return destination;
    } catch (error) {
        output(`失敗: ${error.message}\n${published ?
            `検証済みZIPは出力済みですが、後処理に失敗しました: ${published}` :
            "新しい配布ZIPは出力していません。ログを確認してください。"}\n`);
        throw error;
    } finally {
        process.off("SIGINT", cancel);
        process.off("SIGTERM", cancel);
        try {
            for (const child of children) await stopChild(child);
            if (partial) await rm(partial, { force: true });
            if (stage) await rm(stage, { recursive: true, force: true, maxRetries: 3, retryDelay: 500 });
        } finally {
            await releaseLock();
            if (logStream) {
                if (!logStream.destroyed) await new Promise((resolveEnd) => logStream.end(resolveEnd));
                logStream = undefined;
            }
        }
    }
}

if (process.argv[1] && process.argv[1] !== "-" && (await realpath(resolve(process.argv[1]))).toLowerCase() ===
    (await realpath(fileURLToPath(import.meta.url))).toLowerCase()) {
    main().catch((error) => { process.stderr.write(`配布処理エラー: ${error.message}\n`); process.exitCode = 1; });
}
