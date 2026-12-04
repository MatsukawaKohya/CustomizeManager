import { NextRequest } from "next/server";
import { logoutSession } from "../../../lib/auth.server";
import { apiFailure, clearSessionCookie, json, mutationInput, sessionToken } from "../../../lib/api.server";

export async function POST(request: NextRequest) {
    try {
        await mutationInput(request, 4096);
        await logoutSession(sessionToken(request));
        return clearSessionCookie(json({ loggedOut: true }));
    } catch (error: unknown) { return apiFailure(error); }
}
