import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import { test } from "node:test";
import { cp, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { updateApplication, operationLock } from "../deployment/operations/manage-server.mjs";
import { readJson, verifyPackage, writeJson, writeManifest } from "../deployment/operations/files.mjs";
import {
    WindowsBackend, assertOwnedTask, freePort, ownedProcesses, requestLocal, settingsAt, startApplication,
    stopApplication, taskArguments, validateSettings
} from "../deployment/operations/server.mjs";
import { powershellScript, processInfo, stopProcess } from "../deployment/operations/windows.mjs";
import { validateWriteOrigin } from "../app/lib/customizations.ts";

const deployment = resolve(dirname(fileURLToPath(import.meta.url)), "..", "deployment");

async function packageFixture(root, version, broken = false) {
    const source = join(root, version);
    await mkdir(join(source, ".next"), { recursive: true });
    await cp(deployment, source, { recursive: true });
    await writeFile(join(source, ".next", "BUILD_ID"), version);
    await writeFile(join(source, "server.js"), broken ? "throw new Error('fixture refuses to start');" : `
const http = require('node:http');
const server = http.createServer((req, res) => {
    if (req.url === '/api/auth/session') {
        res.setHeader('Content-Type', 'application/json'); res.end('{"user":null}');
    } else if (req.url === '/api/auth/login') {
        res.statusCode = process.env.CUSTOMIZE_MANAGER_ALLOW_HTTP === '1' ? 400 : 403;
        res.setHeader('Content-Type', 'application/json'); res.end('{"error":"fixture validation"}');
    } else {
        res.setHeader('Content-Type', 'text/html'); res.end('<input id="login-user"><div>${version}</div>');
    }
});
server.listen(Number(process.env.PORT), process.env.HOSTNAME);
`);
    await writeJson(join(source, "deployment-info.json"), {
        application: "CustomizeManager", buildId: version, builtAt: "2026-12-02T00:00:00.000Z",
        platform: process.platform, architecture: process.arch, nodeMajor: Number(process.versions.node.split(".")[0])
    });
    await writeManifest(source);
    return source;
}

class DirectBackend {
    root;
    configured = false;
    failNextStart = false;
    async task(home) {
        if (!this.configured) return null;
        return { state: this.root && this.root.exitCode === null && this.root.signalCode === null ? "Running" : "Ready",
            execute: process.execPath, arguments: taskArguments(home), userId: "LOCALSERVICE", actionCount: 1 };
    }
    async configureTask() { this.configured = true; }
    async configureIis() {}
    async removeTask() { this.configured = false; }
    async verifyPublic(settings) {
        assert.equal((await requestLocal(`http://127.0.0.1:${settings.backendPort}/api/auth/session`)).status, 200);
    }
    async startTask(home) {
        if (this.failNextStart) {
            this.failNextStart = false;
            throw new Error("fixture start fails after promotion");
        }
        this.root = spawn(process.execPath, [join(home, "app", "operations", "run-server.mjs"), "--home", home], {
            cwd: home, windowsHide: true, stdio: ["ignore", "pipe", "pipe"]
        });
        this.root.stdout.on("data", () => {});
        this.root.stderr.on("data", () => {});
        await once(this.root, "spawn");
    }
    async stopTask() {
        if (this.root?.exitCode === null && this.root.signalCode === null) {
            const identity = await processInfo(this.root.pid);
            if (identity) await stopProcess(identity);
        }
    }
}

test("IIS startup probes use browser-normalized origins and preserve non-default Host ports", async () => {
    const headers = [];
    let mode = "normal";
    const server = createServer((request, response) => {
        headers.push({ host: request.headers.host, origin: request.headers.origin });
        response.setHeader("Content-Type", "application/json");
        if (request.url === "/api/auth/session") {
            if (mode === "session-proxy-error") {
                response.statusCode = 502;
                response.setHeader("Content-Type", "text/html");
                response.end("<html>IIS proxy error</html>");
            } else response.end('{"user":null}');
        } else if (mode === "login-proxy-error") {
            response.statusCode = 400;
            response.setHeader("Content-Type", "text/html");
            response.end("<html>IIS invalid request</html>");
        } else if (mode === "origin-rejected") {
            response.statusCode = 403;
            response.end('{"error":"Origin check rejected"}');
        } else {
            try {
                validateWriteOrigin(request.headers.origin ?? null, request.headers.host ?? null, "http:", "same-origin");
                response.statusCode = 400;
                response.end('{"error":"Logon ID is required"}');
            } catch (error) {
                response.statusCode = error.status;
                response.end(JSON.stringify({ error: error.message }));
            }
        }
    });
    await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
    try {
        const address = server.address();
        assert.ok(address && typeof address !== "string");
        const settings = { iisAddress: "127.0.0.1", iisPort: address.port, publicHost: "Portal.Example.Test", allowHttp: true };
        const backend = new WindowsBackend();
        await backend.verifyPublic(settings);
        assert.deepEqual(headers, [
            { host: `portal.example.test:${address.port}`, origin: undefined },
            { host: `portal.example.test:${address.port}`, origin: `http://portal.example.test:${address.port}` }
        ]);
        mode = "origin-rejected";
        await assert.rejects(() => backend.verifyPublic(settings), /HTTP 403、期待値 400.*Origin check rejected/);
        mode = "login-proxy-error";
        await assert.rejects(() => backend.verifyPublic(settings), /HTTP 400、期待値 400.*JSON形式ではありません/);
        mode = "session-proxy-error";
        await assert.rejects(() => backend.verifyPublic(settings), /HTTP 502、期待値 200.*JSON形式ではありません/);
    } finally { await new Promise((resolveClose) => server.close(resolveClose)); }
});

test("Windows task and IIS command templates parse correctly without applying server configuration", {
    skip: process.platform !== "win32"
}, async () => {
    for (const action of ["admin", "process", "stopProcess", "task", "configure", "start", "stop", "removeTask", "iis"]) {
        const code = powershellScript(action);
        const { powershell } = await import("../deployment/operations/windows.mjs");
        const parser = spawn(powershell, ["-NoProfile", "-NonInteractive", "-Command", `
$tokens = $null; $errors = $null
[System.Management.Automation.Language.Parser]::ParseInput($env:CM_PARSE_INPUT, [ref]$tokens, [ref]$errors) | Out-Null
if ($errors.Count) { $errors | Format-List; exit 1 }
`], { windowsHide: true, env: { ...process.env, CM_PARSE_INPUT: code }, stdio: ["ignore", "ignore", "pipe"] });
        let errors = "";
        parser.stderr.on("data", (chunk) => { errors += chunk; });
        const [exit] = await once(parser, "close");
        assert.equal(exit, 0, `${action}: ${errors}`);
    }
});

test("server operations preserve configuration, stop only owned processes, update running app and restore the previous app after failure", {
    skip: process.platform !== "win32"
}, async () => {
    const root = await mkdtemp(join(tmpdir(), "CM-server-operations-test-"));
    const home = join(root, "installed");
    const backend = new DirectBackend();
    let settings;
    try {
        await mkdir(join(home, "config"), { recursive: true });
        const env = "DB_HOST=127.0.0.1\nDB_PORT=5432\nDB_NAME=not_used\nDB_USER=test_only\nDB_PASSWORD=not_a_real_secret\nDB_SSLMODE=disable\n";
        await writeFile(join(home, "config", "app.env"), env);
        const first = await packageFixture(root, "first");
        settings = validateSettings({ ...JSON.parse(await readFile(join(first, "server-defaults.json"), "utf8")),
            backendPort: await freePort(), publicHost: "localhost", iisAddress: "127.0.0.1", taskName: "CustomizeManager_Test" });
        await writeJson(join(home, "config", "server.json"), settings);
        const result = await updateApplication(first, home, backend);
        assert.equal(result.wasRunning, false);
        assert.equal((await ownedProcesses(home)).length, 0);
        await stat(join(home, "Start-App.cmd"));
        await stat(join(home, "Stop-App.cmd"));
        assert.equal(await readFile(join(home, "config", "app.env"), "utf8"), env);
        await startApplication(home, settings, backend);
        assert.ok((await requestLocal(`http://127.0.0.1:${settings.backendPort}/`)).body.includes("first"));
        assert.equal(await startApplication(home, settings, backend), false);
        const lock = await operationLock(home);
        await assert.rejects(() => operationLock(home), /別の更新/);
        await lock();
        const second = await packageFixture(root, "second");
        const updated = await updateApplication(second, home, backend);
        assert.equal(updated.wasRunning, true);
        assert.ok(updated.backup);
        assert.ok((await requestLocal(`http://127.0.0.1:${settings.backendPort}/`)).body.includes("second"));
        const broken = await packageFixture(root, "broken", true);
        await assert.rejects(() => updateApplication(broken, home, backend), /起動前|終了|refuses/);
        assert.ok((await requestLocal(`http://127.0.0.1:${settings.backendPort}/`)).body.includes("second"));
        backend.failNextStart = true;
        await assert.rejects(() => updateApplication(first, home, backend), /fixture start fails/);
        assert.ok((await requestLocal(`http://127.0.0.1:${settings.backendPort}/`)).body.includes("second"));
        assert.equal(await readFile(join(home, "config", "app.env"), "utf8"), env);
        assert.deepEqual(await settingsAt(home), settings);
        const recordPath = join(home, "runtime", "process.json");
        const originalRecord = await readJson(recordPath);
        try {
            await writeJson(recordPath, { ...originalRecord, child: await processInfo(process.pid) });
            await assert.rejects(() => stopApplication(home, settings, backend), /管理情報が不正/);
        } finally { await writeJson(recordPath, originalRecord); }
        assert.ok((await requestLocal(`http://127.0.0.1:${settings.backendPort}/`)).body.includes("second"));
        assert.equal(await stopApplication(home, settings, backend), true);
        assert.equal((await ownedProcesses(home)).length, 0);
        assert.equal(await stopApplication(home, settings, backend), false);
        await writeFile(join(first, "server.js"), "tampered");
        await assert.rejects(() => verifyPackage(first), /不一致/);
        assert.throws(() => assertOwnedTask({ execute: "other.exe", actionCount: 1, arguments: "other", userId: "SYSTEM" }, home), /別の処理/);
    } finally {
        if (settings) await stopApplication(home, settings, backend);
        await rm(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 300 });
    }
});
