import { NextRequest } from "next/server";
import { parseLogin } from "../../../lib/staff";
import { loginWithPassword } from "../../../lib/auth.server";
import { apiFailure, json, mutationInput, requireCredentialTransport, sessionToken, setSessionCookie } from "../../../lib/api.server";

export async function POST(request: NextRequest) {
    try {
        requireCredentialTransport(request);
        const login = parseLogin(await mutationInput(request, 4096));
        const result = await loginWithPassword(login, sessionToken(request));
        return setSessionCookie(json({ user: result.user }), result.token, result.expires);
    } catch (error: unknown) { return apiFailure(error); }
}
