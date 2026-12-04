import { NextRequest } from "next/server";
import { parseStaff } from "../../lib/staff";
import { listStaff, lockStaffManagement, saveStaff } from "../../lib/staff-db.server";
import { inTransaction } from "../../lib/customizations-db.server";
import { apiFailure, json, mutationInput, requireApiUser, requireCredentialTransport } from "../../lib/api.server";

export async function GET(request: NextRequest) {
    try { await requireApiUser(request, ["admin"]); return json({ staff: await listStaff() }); }
    catch (error: unknown) { return apiFailure(error); }
}

async function save(request: NextRequest, creating: boolean) {
    try {
        await requireApiUser(request, ["admin"]);
        if (creating) requireCredentialTransport(request);
        const input = parseStaff(await mutationInput(request, 16384), creating);
        const staff = await inTransaction(async (client) => {
            await lockStaffManagement(client);
            const actor = await requireApiUser(request, ["admin"], client, true);
            return saveStaff(client, input, actor, creating);
        });
        return json({ staff }, creating ? 201 : 200);
    } catch (error: unknown) { return apiFailure(error); }
}

export async function POST(request: NextRequest) { return save(request, true); }
export async function PATCH(request: NextRequest) { return save(request, false); }
