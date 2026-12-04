import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, stat } from "node:fs/promises";
import { Agent, request } from "node:http";
import { createServer } from "node:net";
import { join, parse, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { once } from "node:events";
import { readJson } from "./files.mjs";
import { processInfo, stopProcess, windowsOperation } from "./windows.mjs";

export const DEFAULT_HOME = String.raw`C:\Apps\CustomizeManager`;

export function validateHome(path) {
    if (typeof path !== "string" || !path.trim()) throw new Error("配置フォルダーを指定してください。");
    const home = resolve(path);
    if (home === parse(home).root || /["<>|&^%!]/.test(home)) throw new Error("アプリ専用の配置フォルダーを指定してください。");
    return home;
}

export function validateSettings(value) {
    if (!value || value.application !== "CustomizeManager" || typeof value.allowHttp !== "boolean" ||
        value.backendHost !== "127.0.0.1" ||
        !Number.isInteger(value.backendPort) || value.backendPort < 1024 || value.backendPort > 65535 ||
        !Number.isInteger(value.iisPort) || value.iisPort < 1 || value.iisPort > 65535 ||
        !/^CustomizeManager[A-Za-z0-9_-]*$/.test(value.iisSite) ||
        !/^CustomizeManager[A-Za-z0-9_-]*$/.test(value.taskName) ||
        !/^(?:\d{1,3}\.){3}\d{1,3}$/.test(value.iisAddress) ||
        !value.iisAddress.split(".").every((part) => Number(part) <= 255) ||
        !/^[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/.test(value.publicHost)) {
        throw new Error("config\\server.jsonの形式が不正です。設定を確認してください。");
    }
    return value;
}

export async function settingsAt(home) {
    return validateSettings(await readJson(join(home, "config", "server.json")));
}

export function taskArguments(home) {
    return `"${join(home, "app", "operations", "run-server.mjs")}" --home "${home}"`;
}

export function assertOwnedTask(task, home) {
    if (task && (task.actionCount !== 1 || typeof task.execute !== "string" ||
        typeof task.userId !== "string" || task.execute.toLowerCase() !== process.execPath.toLowerCase() ||
        task.arguments !== taskArguments(home) ||
        !["LOCALSERVICE", "LOCAL SERVICE", "NT AUTHORITY\\LOCAL SERVICE", "S-1-5-19"].includes(task.userId.toUpperCase()))) {
        throw new Error("同名のタスクが別の処理を実行しています。既存タスクは変更・停止しません。");
    }
    return task;
}

export async function requestLocal(url, method = "GET", body, headers = {}) {
    const agent = new Agent({ keepAlive: false, proxyEnv: {} });
    try {
        return await new Promise((resolveResponse, reject) => {
            const req = request(url, { method, agent, headers }, (response) => {
                const chunks = [];
                response.on("data", (chunk) => chunks.push(chunk));
                response.once("error", reject);
                response.once("end", () => resolveResponse({ status: response.statusCode, body: Buffer.concat(chunks).toString("utf8") }));
            });
            req.setTimeout(10000, () => req.destroy(new Error("起動確認のHTTP要求がタイムアウトしました。")));
            req.once("error", reject);
            req.end(body);
        });
    } finally { agent.destroy(); }
}

function verifyProbeResponse(response, label, expectedStatus, valid) {
    const failure = (detail) => new Error(
        `${label}に失敗しました。（HTTP ${response.status}、期待値 ${expectedStatus}）${detail}`
    );
    let data;
    try { data = JSON.parse(response.body); }
    catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
        throw failure("応答がJSON形式ではありません。IISの転送設定とログを確認してください。");
    }
    if (response.status !== expectedStatus || !valid(data)) {
        const detail = typeof data?.error === "string" ?
            data.error.replace(/[\u0000-\u001f\u007f]/g, " ").slice(0, 240) :
            "応答形式が想定と一致しません。";
        throw failure(detail);
    }
}

export async function freePort() {
    const server = createServer();
    await new Promise((resolveListen, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolveListen);
    });
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("検証用ポートを取得できません。");
    await new Promise((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()));
    return address.port;
}

export async function ensurePortFree(port) {
    const server = createServer();
    await new Promise((resolveListen, reject) => {
        server.once("error", (error) => reject(new Error(
            `${port}番が別のプロセスで使用中です。以前の手動起動が残っている場合は、そのPowerShellでCtrl+Cを押してください。既存プロセスは自動停止しません。`,
            { cause: error }
        )));
        server.listen(port, "127.0.0.1", resolveListen);
    });
    await new Promise((resolveClose, reject) => server.close((error) => error ? reject(error) : resolveClose()));
}

export async function waitForServer(port, alive = async () => true) {
    const deadline = Date.now() + 60000;
    let lastError;
    while (Date.now() < deadline) {
        if (!await alive()) throw new Error("アプリが起動前に終了しました。logsフォルダーのサーバーログを確認してください。");
        try {
            const response = await requestLocal(`http://127.0.0.1:${port}/api/auth/session`);
            if (response.status === 200 && JSON.parse(response.body).user === null) return;
            lastError = new Error(`セッションAPIがHTTP ${response.status}を返しました。DB接続設定を確認してください。`);
        } catch (error) { lastError = error; }
        await delay(300);
    }
    throw new Error("アプリの起動を60秒以内に確認できませんでした。", { cause: lastError });
}

async function stopSpawnedChild(child, identity, entry) {
    if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
    const current = identity ?? await processInfo(child.pid);
    if (current && (current.parentPid !== process.pid ||
        !current.executable?.toLowerCase().endsWith("\\node.exe") ||
        !current.commandLine?.toLowerCase().includes(entry.toLowerCase()))) {
        throw new Error("検証・起動した子プロセスの識別情報が一致しません。対象外のプロセスは停止しません。");
    }
    if (current) await stopProcess(current);
}

export async function smokePackage(app, home, settings) {
    const port = await freePort();
    const envFile = join(home, "config", "app.env");
    await stat(envFile);
    const child = spawn(process.execPath, [`--env-file=${envFile}`, join(app, "server.js")], {
        cwd: app, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: String(port),
            CUSTOMIZE_MANAGER_ALLOW_HTTP: settings.allowHttp ? "1" : "0", NEXT_TELEMETRY_DISABLED: "1" }
    });
    let errors = "";
    child.stdout.on("data", () => {});
    child.stderr.on("data", (chunk) => { errors = (errors + chunk).slice(-12000); });
    child.once("error", (error) => { errors += error.message; });
    let identity;
    try {
        await once(child, "spawn");
        identity = await processInfo(child.pid);
        await waitForServer(port, async () => child.exitCode === null && child.signalCode === null);
        const response = await requestLocal(`http://127.0.0.1:${port}/`);
        if (response.status !== 200 || !response.body.includes('id="login-user"')) throw new Error("新しいアプリのログイン画面を確認できませんでした。");
        const login = await requestLocal(`http://127.0.0.1:${port}/api/auth/login`, "POST", JSON.stringify({ logonId: "", password: "" }),
            { "Content-Type": "application/json", Origin: `http://127.0.0.1:${port}` });
        verifyProbeResponse(login, "新しいアプリのログインAPI確認", settings.allowHttp ? 400 : 403,
            (data) => typeof data?.error === "string" && data.error.length > 0);
    } catch (error) {
        throw new Error(`${error.message}${errors ? `\n${errors}` : ""}`, { cause: error });
    } finally {
        await stopSpawnedChild(child, identity, join(app, "server.js"));
        if (child.exitCode === null && child.signalCode === null) {
            await Promise.race([once(child, "close"), delay(10000, undefined, { ref: false }).then(() => { throw new Error("検証プロセスの終了を確認できません。"); })]);
        }
    }
}

export async function ownedProcesses(home) {
    const record = await readJson(join(home, "runtime", "process.json"), true);
    if (!record) return [];
    if (record.application !== "CustomizeManager" || resolve(record.home).toLowerCase() !== resolve(home).toLowerCase()) {
        throw new Error("プロセス管理情報が別のアプリを指しています。停止しません。");
    }
    const result = [];
    for (const [kind, expected] of [["root", join(home, "app", "operations", "run-server.mjs")], ["child", join(home, "app", "server.js")]]) {
        const identity = record[kind];
        if (!identity) continue;
        if (!Number.isInteger(identity.pid) || !identity.commandLine?.toLowerCase().includes(expected.toLowerCase()) ||
            !identity.executable?.toLowerCase().endsWith("\\node.exe")) {
            throw new Error("プロセス管理情報が不正です。対象外のプロセスは停止しません。");
        }
        const current = await processInfo(identity.pid);
        if (current && current.created === identity.created && current.executable?.toLowerCase() === identity.executable.toLowerCase() &&
            current.commandLine === identity.commandLine) result.push(identity);
    }
    return result;
}

export class WindowsBackend {
    async task(home, settings) { return assertOwnedTask(await windowsOperation("task", settings), home); }
    async configureTask(home, settings) {
        await this.task(home, settings);
        await windowsOperation("configure", { home, node: process.execPath, arguments: taskArguments(home), taskName: settings.taskName });
    }
    async startTask(home, settings) {
        if (!await this.task(home, settings)) throw new Error("常駐タスクがありません。先にUpdate-App.cmdを実行してください。");
        await windowsOperation("start", settings);
    }
    async stopTask(home, settings) {
        if (await this.task(home, settings)) await windowsOperation("stop", settings);
    }
    async removeTask(home, settings) {
        if (await this.task(home, settings)) await windowsOperation("removeTask", settings);
    }
    async configureIis(home, settings, xml) {
        await windowsOperation("iis", { home, settings, xml,
            binding: `${settings.iisAddress}:${settings.iisPort}:${settings.publicHost}` });
    }
    async verifyPublic(settings) {
        const base = `http://${settings.iisAddress}:${settings.iisPort}`;
        const publicUrl = new URL(`http://${settings.publicHost}:${settings.iisPort}`);
        const headers = { Host: publicUrl.host };
        const session = await requestLocal(`${base}/api/auth/session`, "GET", undefined, headers);
        verifyProbeResponse(session, "IIS経由のセッションAPI確認", 200, (data) => data?.user === null);
        const login = await requestLocal(`${base}/api/auth/login`, "POST", '{"logonId":"","password":""}',
            { ...headers, "Content-Type": "application/json", Origin: publicUrl.origin });
        verifyProbeResponse(login, "IIS経由のログインAPI確認", settings.allowHttp ? 400 : 403,
            (data) => typeof data?.error === "string" && data.error.length > 0);
    }
}

export function iisXml(port) {
    return `<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <system.webServer>
    <httpErrors existingResponse="PassThrough" />
    <caching enabled="false" enableKernelCache="false" />
    <rewrite><rules>
      <rule name="CustomizeManager HTTP" stopProcessing="true">
        <match url="(.*)" />
        <conditions><add input="{HTTPS}" pattern="^off$" ignoreCase="true" /></conditions>
        <serverVariables><set name="HTTP_X_FORWARDED_PROTO" value="http" /></serverVariables>
        <action type="Rewrite" url="http://127.0.0.1:${port}/{R:1}" appendQueryString="true" />
      </rule>
      <rule name="CustomizeManager HTTPS" stopProcessing="true">
        <match url="(.*)" />
        <conditions><add input="{HTTPS}" pattern="^on$" ignoreCase="true" /></conditions>
        <serverVariables><set name="HTTP_X_FORWARDED_PROTO" value="https" /></serverVariables>
        <action type="Rewrite" url="http://127.0.0.1:${port}/{R:1}" appendQueryString="true" />
      </rule>
    </rules></rewrite>
  </system.webServer>
</configuration>`;
}

export async function startApplication(home, settings, backend) {
    const running = await ownedProcesses(home);
    if (running.length) {
        await waitForServer(settings.backendPort, async () => (await ownedProcesses(home)).length > 0);
        await backend.verifyPublic(settings);
        return false;
    }
    const task = await backend.task(home, settings);
    if (task?.state === "Running") throw new Error("常駐タスクが起動処理中です。少し待って再実行してください。");
    await ensurePortFree(settings.backendPort);
    await backend.startTask(home, settings);
    await waitForServer(settings.backendPort, async () => {
        const task = await backend.task(home, settings);
        return task !== null && task.state !== "Disabled";
    });
    const deadline = Date.now() + 10000;
    let tracked = false;
    while (Date.now() < deadline) {
        if ((await ownedProcesses(home)).some((identity) => identity.commandLine.toLowerCase().includes(join(home, "app", "server.js").toLowerCase()))) {
            tracked = true;
            break;
        }
        await delay(200);
    }
    if (!tracked) {
        throw new Error("起動したアプリのプロセス情報を確認できません。");
    }
    await backend.verifyPublic(settings);
    return true;
}

export async function stopApplication(home, settings, backend) {
    const before = await ownedProcesses(home);
    const task = await backend.task(home, settings);
    if (!before.length && task?.state !== "Running") return false;
    if (task?.state === "Running") await backend.stopTask(home, settings);
    const after = await ownedProcesses(home);
    const identities = [...new Map([...before, ...after].map((identity) => [`${identity.pid}:${identity.created}`, identity])).values()];
    for (const identity of identities.reverse()) await stopProcess(identity);
    const deadline = Date.now() + 10000;
    while ((await ownedProcesses(home)).length && Date.now() < deadline) await delay(200);
    if ((await ownedProcesses(home)).length) throw new Error("アプリの停止を確認できませんでした。");
    return true;
}

export async function runServer(home) {
    home = validateHome(home);
    const settings = await settingsAt(home);
    const app = join(home, "app");
    const marker = await readJson(join(home, "installation.json"));
    if (marker.application !== "CustomizeManager") throw new Error("この配置フォルダーはCustomizeManagerではありません。");
    await mkdir(join(home, "runtime"), { recursive: true });
    await mkdir(join(home, "logs"), { recursive: true });
    const log = createWriteStream(join(home, "logs", "server.log"), { flags: "a" });
    await once(log, "open");
    let child;
    let childIdentity;
    try {
        if ((await ownedProcesses(home)).length) throw new Error("以前のアプリプロセスが残っています。Stop-App.cmdで停止してください。");
        await ensurePortFree(settings.backendPort);
        const root = await processInfo(process.pid);
        if (!root?.executable || !root.commandLine || !root.created) throw new Error("常駐プロセスの識別情報を取得できません。");
        const { writeJson } = await import("./files.mjs");
        await writeJson(join(home, "runtime", "process.json"), { application: "CustomizeManager", home, root, child: null });
        await stat(join(home, "config", "app.env"));
        child = spawn(process.execPath, [`--env-file=${join(home, "config", "app.env")}`, join(app, "server.js")], {
            cwd: app, windowsHide: true, stdio: ["ignore", "pipe", "pipe"],
            env: { ...process.env, NODE_ENV: "production", HOSTNAME: "127.0.0.1", PORT: String(settings.backendPort),
                CUSTOMIZE_MANAGER_ALLOW_HTTP: settings.allowHttp ? "1" : "0", NEXT_TELEMETRY_DISABLED: "1" }
        });
        const closed = new Promise((resolveExit, reject) => {
            child.once("error", reject);
            child.once("close", (code) => resolveExit(code ?? 1));
        });
        child.stdout.on("data", (chunk) => log.write(chunk));
        child.stderr.on("data", (chunk) => log.write(chunk));
        await once(child, "spawn");
        childIdentity = await processInfo(child.pid);
        if (!root || !childIdentity) throw new Error("起動プロセスの管理情報を取得できません。");
        await writeJson(join(home, "runtime", "process.json"), { application: "CustomizeManager", home, root, child: childIdentity });
        const code = await closed;
        if (code !== 0) throw new Error(`アプリが終了しました。（終了コード ${code}）`);
    } catch (error) {
        log.write(`\n${new Date().toISOString()} 起動・実行エラー: ${error.stack ?? error.message}\n`);
        throw error;
    } finally {
        await stopSpawnedChild(child, childIdentity, join(app, "server.js"));
        await new Promise((resolveEnd) => log.end(resolveEnd));
    }
}
