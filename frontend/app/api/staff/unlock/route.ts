import { NextRequest } from "next/server";
import { parseStaffAction } from "../../../lib/staff";
import { lockStaffManagement, unlockStaff } from "../../../lib/staff-db.server";
import { inTransaction } from "../../../lib/customizations-db.server";
import { apiFailure, json, mutationInput, requireApiUser } from "../../../lib/api.server";

export async function POST(request: NextRequest) {
    try {
        await requireApiUser(request, ["admin"]);
        const input = parseStaffAction(await mutationInput(request, 4096), "unlock");
        const staff = await inTransaction(async (client) => {
            await lockStaffManagement(client);
            const actor = await requireApiUser(request, ["admin"], client, true);
            return unlockStaff(client, input.code, input.version, actor);
        });
        return json({ staff });
    } catch (error: unknown) { return apiFailure(error); }
}
