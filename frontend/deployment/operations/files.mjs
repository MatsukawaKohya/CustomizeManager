import { createHash, randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { cp, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { basename, isAbsolute, join, relative, resolve, sep } from "node:path";

export function isEnvironmentFile(path) {
    const name = basename(path).toLowerCase();
    return name.startsWith(".env") || /\.env(?:\.|$)/.test(name);
}

export async function hashFile(path) {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(path)) hash.update(chunk);
    return hash.digest("hex");
}

export async function inventory(directory, check = () => {}) {
    const files = [];
    async function visit(current) {
        for (const entry of await readdir(current, { withFileTypes: true })) {
            check();
            const path = join(current, entry.name);
            if (isEnvironmentFile(path)) throw new Error(`接続設定ファイルが配布内容に含まれています: ${relative(directory, path)}`);
            if (entry.isSymbolicLink()) throw new Error(`配布内容に外部参照リンクが残っています: ${relative(directory, path)}`);
            if (entry.isDirectory()) await visit(path);
            else if (entry.isFile()) files.push({ path: relative(directory, path), sha256: await hashFile(path) });
            else throw new Error(`配布できない種類のファイルです: ${relative(directory, path)}`);
        }
    }
    await visit(directory);
    return files.sort((a, b) => a.path.localeCompare(b.path, "en"));
}

export async function copyDeployment(source, destination, check = () => {}) {
    await cp(source, destination, {
        recursive: true, dereference: true, force: true,
        filter: (path) => { check(); return !isEnvironmentFile(path); }
    });
}

export function verifyInventory(expected, actual) {
    if (JSON.stringify(expected) !== JSON.stringify(actual)) {
        throw new Error("配布ファイルの不足または内容の不一致を検出しました。");
    }
}

export async function readJson(path, optional = false) {
    try { return JSON.parse(await readFile(path, "utf8")); }
    catch (error) {
        if (optional && error.code === "ENOENT") return null;
        throw error;
    }
}

export async function writeJson(path, value) {
    const temporary = `${path}.${randomBytes(6).toString("hex")}.tmp`;
    try {
        await writeFile(temporary, JSON.stringify(value, null, 2), { encoding: "utf8", flag: "wx" });
        await rename(temporary, path);
    } finally { await rm(temporary, { force: true }); }
}

export function inside(directory, path) {
    const result = relative(resolve(directory), resolve(path));
    return result !== "" && result !== ".." && !result.startsWith(`..${sep}`) && !isAbsolute(result);
}

export async function writeManifest(directory) {
    const files = await inventory(directory);
    await writeJson(join(directory, "deployment-manifest.json"), { application: "CustomizeManager", version: 1, files });
    return files;
}

export async function verifyPackage(directory) {
    const info = await readJson(join(directory, "deployment-info.json"));
    const manifest = await readJson(join(directory, "deployment-manifest.json"));
    if (info.application !== "CustomizeManager" || manifest.application !== "CustomizeManager" ||
        manifest.version !== 1 || !Array.isArray(manifest.files) || manifest.files.length === 0) {
        throw new Error("CustomizeManagerの検証済み配布物ではありません。");
    }
    const actual = (await inventory(directory)).filter((file) => file.path !== "deployment-manifest.json");
    verifyInventory(manifest.files, actual);
    const required = ["server.js", join(".next", "BUILD_ID"), "server-defaults.json",
        join("operations", "run-server.mjs"), join("operations", "manage-server.mjs"),
        "README-server.md", "README-server-setup.md", "Start-App.cmd", "Stop-App.cmd", "Update-App.cmd"];
    if (required.some((path) => !actual.some((file) => file.path === path))) throw new Error("サーバー操作用ファイルが不足しています。");
    if (info.platform !== process.platform || info.architecture !== process.arch ||
        info.nodeMajor !== Number(process.versions.node.split(".")[0])) {
        throw new Error(`配布先のOS・CPU・Node.jsが一致しません。必要構成: ${info.platform}/${info.architecture}/Node.js ${info.nodeMajor}`);
    }
    return info;
}
