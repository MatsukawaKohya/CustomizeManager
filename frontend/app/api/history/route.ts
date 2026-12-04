import { NextRequest } from "next/server";
import { recordKey } from "../../lib/customizations";
import { getHistory } from "../../lib/customizations-db.server";
import { apiFailure, json, requireApiUser } from "../../lib/api.server";

export async function GET(request: NextRequest) {
    try {
        await requireApiUser(request);
        return json({ history: await getHistory(recordKey(Object.fromEntries(request.nextUrl.searchParams))) });
    }
    catch (error: unknown) { return apiFailure(error); }
}
