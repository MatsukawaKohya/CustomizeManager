import { NextRequest } from "next/server";
import { parseStaffAction } from "../../../lib/staff";
import { lockStaffManagement, resetStaffPassword } from "../../../lib/staff-db.server";
import { inTransaction } from "../../../lib/customizations-db.server";
import { apiFailure, json, mutationInput, requireApiUser, requireCredentialTransport } from "../../../lib/api.server";

export async function POST(request: NextRequest) {
    try {
        await requireApiUser(request, ["admin"]);
        requireCredentialTransport(request);
        const input = parseStaffAction(await mutationInput(request, 4096), "password");
        if (input.password === null) throw new Error("Password validation did not return a password");
        const password = input.password;
        const staff = await inTransaction(async (client) => {
            await lockStaffManagement(client);
            const actor = await requireApiUser(request, ["admin"], client, true);
            return resetStaffPassword(client, input.code, password, input.version, actor);
        });
        return json({ staff });
    } catch (error: unknown) { return apiFailure(error); }
}
