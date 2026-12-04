import { NextRequest } from "next/server";
import { parsePasswordChange } from "../../../lib/staff";
import { changeOwnPassword } from "../../../lib/auth.server";
import { apiFailure, clearSessionCookie, json, mutationInput, requireCredentialTransport, sessionToken } from "../../../lib/api.server";

export async function POST(request: NextRequest) {
    try {
        requireCredentialTransport(request);
        const input = parsePasswordChange(await mutationInput(request, 4096));
        await changeOwnPassword(sessionToken(request), input.currentPassword, input.password);
        return clearSessionCookie(json({ passwordChanged: true }));
    } catch (error: unknown) { return apiFailure(error); }
}
