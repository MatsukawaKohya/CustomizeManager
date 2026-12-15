import { NextRequest } from "next/server";
import { createSearchCsv, parseSearchInput } from "../../../lib/customizations";
import { exportRecords, getMasters, inTransaction, searchRecords } from "../../../lib/customizations-db.server";
import { apiFailure, json, mutationInput, requireApiUser } from "../../../lib/api.server";

export async function POST(request: NextRequest) {
    try {
        await requireApiUser(request);
        const { conditions, page, pageSize, exportCsv } = parseSearchInput(await mutationInput(request));
        if (!exportCsv) return json(await searchRecords(conditions, page, pageSize));
        const csv = await inTransaction(async (client) => {
            await client.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
            await requireApiUser(request, undefined, client);
            return createSearchCsv(await exportRecords(conditions, client), await getMasters(client));
        });
        return new Response(csv, { headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": 'attachment; filename="customizations.csv"',
            "Cache-Control": "no-store"
        } });
    } catch (error: unknown) { return apiFailure(error); }
}
