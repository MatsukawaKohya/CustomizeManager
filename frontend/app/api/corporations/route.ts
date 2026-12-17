import { NextRequest } from "next/server";
import { CORPORATION_CREATION_ENABLED, InputError, parseCorporationInput, parseRecordPatch, parseSearch, recordKey,
    validateMasterConfiguration } from "../../lib/customizations";
import { createCorporation, getMasters, getRecord, inTransaction, searchRecords, updateRecord } from "../../lib/customizations-db.server";
import { apiFailure, json, mutationInput, requireApiUser } from "../../lib/api.server";

export async function GET(request: NextRequest) {
    try {
        await requireApiUser(request);
        const params = request.nextUrl.searchParams;
        if (params.get("detail") === "1") {
            return json({ record: await getRecord(recordKey(Object.fromEntries(params))) });
        }
        const { conditions, page, pageSize } = parseSearch(params);
        return json(await searchRecords(conditions, page, pageSize));
    } catch (error: unknown) { return apiFailure(error); }
}

export async function PATCH(request: NextRequest) {
    try {
        await requireApiUser(request, ["admin", "editor"]);
        const input = await mutationInput(request);
        return json(await inTransaction(async (client) => {
            const actor = await requireApiUser(request, ["admin", "editor"], client, true);
            const masters = await getMasters(client);
            validateMasterConfiguration(masters);
            return updateRecord(client, parseRecordPatch(input, masters), actor);
        }));
    } catch (error: unknown) { return apiFailure(error); }
}

export async function POST(request: NextRequest) {
    try {
        await requireApiUser(request, ["admin", "editor"]);
        if (!CORPORATION_CREATION_ENABLED) throw new InputError("法人情報の新規登録は現在停止しています。", 403);
        const input = await mutationInput(request);
        const record = await inTransaction(async (client) => {
            const actor = await requireApiUser(request, ["admin", "editor"], client, true);
            const masters = await getMasters(client);
            validateMasterConfiguration(masters);
            return createCorporation(client, parseCorporationInput(input, masters), actor);
        });
        return json({ record }, 201);
    } catch (error: unknown) { return apiFailure(error); }
}
export function PUT() { return json({ error: "更新は編集可能な項目のみを指定してPATCHで行ってください。" }, 405); }
export function DELETE() { return json({ error: "画面からの削除は許可されていません。" }, 405); }
