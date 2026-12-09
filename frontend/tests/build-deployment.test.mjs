import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import {
    acquireBuildLock, addServerSetupGuide, copyDeployment, inventory, verifyInventory,
    verifyRunningServer, zipRoundTrip
} from "../scripts/build-deployment.mjs";
import { verifyPackage, writeManifest } from "../deployment/operations/files.mjs";

test("the full root server setup guide is copied into every deployable package", async () => {
    const root = await mkdtemp(join(tmpdir(), "cm-server-guide-"));
    try {
        const repository = join(root, "repository");
        const payload = join(root, "deployment");
        await mkdir(repository);
        await mkdir(payload);
        await writeFile(join(repository, "README-server.md"), "# Detailed setup guide\nNo secrets.\n");
        await writeFile(join(payload, "README-server.md"), "# ZIP operation shortcuts\n");
        await addServerSetupGuide(repository, payload);
        assert.equal(await readFile(join(payload, "README-server-setup.md"), "utf8"), "# Detailed setup guide\nNo secrets.\n");
        assert.equal(await readFile(join(payload, "README-server.md"), "utf8"), "# ZIP operation shortcuts\n");
    } finally { await rm(root, { recursive: true, force: true }); }
});

test("a distributable package must include the first-time server setup guide", async () => {
    const root = await mkdtemp(join(tmpdir(), "cm-package-guide-test-"));
    try {
        await mkdir(join(root, ".next"), { recursive: true });
        await mkdir(join(root, "operations"), { recursive: true });
        const files = [
            "server.js", ".next/BUILD_ID", "server-defaults.json",
            "operations/run-server.mjs", "operations/manage-server.mjs",
            "README-server.md", "README-server-setup.md",
            "Start-App.cmd", "Stop-App.cmd", "Update-App.cmd"
        ];
        for (const file of files) await writeFile(join(root, file), "package verification fixture");
        await writeFile(join(root, ".next", "BUILD_ID"), "fixture");
        const info = {
            application: "CustomizeManager", nodeMajor: Number(process.versions.node.split(".")[0]),
            platform: process.platform, architecture: process.arch
        };
        await writeFile(join(root, "deployment-info.json"), JSON.stringify(info));
        await writeManifest(root);
        assert.deepEqual(await verifyPackage(root), info);
        await rm(join(root, "README-server-setup.md"));
        await rm(join(root, "deployment-manifest.json"));
        await writeManifest(root);
        await assert.rejects(() => verifyPackage(root), /操作用ファイルが不足/);
    } finally { await rm(root, { recursive: true, force: true }); }
});

test("deployment copying and ZIP round-trip preserve hidden assets, materialize junctions and exclude environment files", {
    skip: process.platform !== "win32"
}, async () => {
    const root = await mkdtemp(join(tmpdir(), "CM deployment's test-"));
    try {
        const source = join(root, "source");
        const dependency = join(root, "dependency");
        const payload = join(root, "payload");
        await mkdir(join(source, ".next", "static"), { recursive: true });
        await mkdir(dependency);
        await writeFile(join(source, "server.js"), "server code");
        await writeFile(join(source, ".next", "static", "app.js"), "JavaScript asset");
        await writeFile(join(source, ".env.production"), "TEST_ONLY_PASSWORD=must-not-be-exported");
        await writeFile(join(source, "app.env"), "TEST_ONLY_PASSWORD=must-not-be-exported");
        await writeFile(join(dependency, "index.js"), "dependency code");
        await symlink(dependency, join(source, "linked-package"), "junction");
        await copyDeployment(source, payload);
        await rm(dependency, { recursive: true });
        assert.equal(await readFile(join(payload, "linked-package", "index.js"), "utf8"), "dependency code");
        const expected = await inventory(payload);
        assert.equal(expected.length, 3);
        const extracted = join(root, "extracted");
        await zipRoundTrip(payload, join(root, "package.zip"), extracted);
        verifyInventory(expected, await inventory(extracted));
        assert.equal(await readFile(join(extracted, ".next", "static", "app.js"), "utf8"), "JavaScript asset");
        await writeFile(join(extracted, "server.js"), "tampered");
        const tampered = await inventory(extracted);
        assert.throws(() => verifyInventory(expected, tampered), /不一致/);
        await writeFile(join(payload, ".env"), "TEST_ONLY_PASSWORD=must-not-be-exported");
        await assert.rejects(() => inventory(payload), /接続設定ファイル/);
    } finally { await rm(root, { recursive: true, force: true }); }
});

test("the Windows build lock rejects concurrent launchers and is reusable after release", {
    skip: process.platform !== "win32"
}, async () => {
    const root = await mkdtemp(join(tmpdir(), "CM-build-lock-test-"));
    let release;
    try {
        release = await acquireBuildLock(root);
        await assert.rejects(() => acquireBuildLock(root), /排他制御/);
        await release();
        release = await acquireBuildLock(root);
    } finally {
        if (release) await release();
        await rm(root, { recursive: true, force: true });
    }
});

test("the smoke check validates actual CSS/JavaScript responses and does not accept an empty authentication fallback", async () => {
    let brokenAsset = false;
    let unexpectedSession = false;
    const server = createServer((request, response) => {
        if (request.url === "/") {
            response.setHeader("Content-Type", "text/html");
            response.end('<input id="login-user"><link href="/_next/static/app.css"><script src="/_next/static/app.js"></script>');
        } else if (request.url === "/_next/static/app.css") {
            response.statusCode = brokenAsset ? 404 : 200;
            response.setHeader("Content-Type", "text/css");
            response.end("body { color: blue; }");
        } else if (request.url === "/_next/static/app.js") {
            response.setHeader("Content-Type", "application/javascript");
            response.end("console.log('asset');");
        } else if (request.url === "/api/auth/session") {
            response.setHeader("Content-Type", "application/json");
            response.end(JSON.stringify({ user: unexpectedSession ? {} : null }));
        } else {
            response.statusCode = 401;
            response.end('{"error":"authentication required"}');
        }
    });
    await new Promise((resolveListen) => server.listen(0, "127.0.0.1", resolveListen));
    try {
        const address = server.address();
        assert.ok(address && typeof address !== "string");
        const base = `http://127.0.0.1:${address.port}`;
        assert.equal(await verifyRunningServer(base), 2);
        brokenAsset = true;
        await assert.rejects(() => verifyRunningServer(base), /画面資材/);
        brokenAsset = false;
        unexpectedSession = true;
        await assert.rejects(() => verifyRunningServer(base), /セッションAPI/);
    } finally { await new Promise((resolveClose) => server.close(resolveClose)); }
});
