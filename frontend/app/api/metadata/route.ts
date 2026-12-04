import { getMetadata } from "../../lib/customizations-db.server";
import { apiFailure, json, requireApiUser } from "../../lib/api.server";

export async function GET(request: NextRequest) {
    try { await requireApiUser(request); return json(await getMetadata()); }
    catch (error: unknown) { return apiFailure(error); }
}
import { NextRequest } from "next/server";
