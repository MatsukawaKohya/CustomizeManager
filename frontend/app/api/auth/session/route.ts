import { NextRequest } from "next/server";
import { getSessionUser } from "../../../lib/auth.server";
import { apiFailure, json, sessionToken } from "../../../lib/api.server";

export async function GET(request: NextRequest) {
    try { return json({ user: await getSessionUser(sessionToken(request)) }); }
    catch (error: unknown) { return apiFailure(error); }
}
