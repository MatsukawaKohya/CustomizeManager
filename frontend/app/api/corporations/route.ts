import { NextRequest } from "next/server";
import { parseRecordPatch, parseSearch, recordKey } from "../../lib/customizations";
import { getRecord, inTransaction, searchRecords, updateRecord } from "../../lib/customizations-db.server";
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
        const patch = parseRecordPatch(await mutationInput(request));
        return json(await inTransaction(async (client) => {
            const actor = await requireApiUser(request, ["admin", "editor"], client, true);
            return updateRecord(client, patch, actor);
        }));
    } catch (error: unknown) { return apiFailure(error); }
}

export function POST() { return json({ error: "取込で管理するデータの新規登録は画面から行えません。" }, 405); }
export function PUT() { return json({ error: "更新はFSE項目のみを指定してPATCHで行ってください。" }, 405); }
export function DELETE() { return json({ error: "画面からの削除は許可されていません。" }, 405); }
