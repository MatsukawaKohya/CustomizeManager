import "server-only";
import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

const PARAMETERS = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };

function derive(password: string, salt: Buffer): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        scrypt(password, salt, 64, PARAMETERS, (error, key) => {
            if (error) reject(error);
            else resolve(key);
        });
    });
}

export async function hashPassword(password: string): Promise<string> {
    const salt = randomBytes(16);
    const key = await derive(password, salt);
    return `$scrypt$v1$${salt.toString("base64url")}$${key.toString("base64url")}`;
}

export async function verifyPassword(password: string, encoded: string): Promise<boolean> {
    const match = /^\$scrypt\$v1\$([A-Za-z0-9_-]{22})\$([A-Za-z0-9_-]{86})$/.exec(encoded);
    if (!match) throw new Error("Invalid stored password hash format");
    const salt = Buffer.from(match[1], "base64url");
    const expected = Buffer.from(match[2], "base64url");
    if (salt.length !== 16 || expected.length !== 64 ||
        salt.toString("base64url") !== match[1] || expected.toString("base64url") !== match[2]) {
        throw new Error("Invalid stored password hash encoding");
    }
    const actual = await derive(password, salt);
    return timingSafeEqual(actual, expected);
}

export function createSessionToken(): string { return randomBytes(32).toString("base64url"); }
export function sessionHash(token: string): string { return createHash("sha256").update(token).digest("hex"); }
export function validSessionToken(token: string | null): token is string {
    return token !== null && /^[A-Za-z0-9_-]{43}$/.test(token);
}
