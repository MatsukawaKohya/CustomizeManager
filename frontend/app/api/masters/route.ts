import { NextRequest } from "next/server";
import { parseMasterInput } from "../../lib/customizations";
import { getMasters, inTransaction, saveMaster } from "../../lib/customizations-db.server";
import { apiFailure, json, mutationInput, requireApiUser } from "../../lib/api.server";

export async function GET(request: NextRequest) {
    try { await requireApiUser(request, ["admin"]); return json({ masters: await getMasters() }); }
    catch (error: unknown) { return apiFailure(error); }
}

async function save(request: NextRequest, creating: boolean) {
    try {
        await requireApiUser(request, ["admin"]);
        const input = parseMasterInput(await mutationInput(request), creating);
        const masters = await inTransaction(async (client) => {
            const actor = await requireApiUser(request, ["admin"], client, true);
            return saveMaster(client, input, creating, actor);
        });
        return json({ masters }, creating ? 201 : 200);
    } catch (error: unknown) { return apiFailure(error); }
}

export async function POST(request: NextRequest) { return save(request, true); }
export async function PATCH(request: NextRequest) { return save(request, false); }
