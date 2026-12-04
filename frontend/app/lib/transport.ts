export function transportPolicy(production: boolean, allowHttp: string | undefined) {
    if (allowHttp !== undefined && allowHttp !== "0" && allowHttp !== "1") {
        throw new Error("CUSTOMIZE_MANAGER_ALLOW_HTTP must be 0 or 1");
    }
    return {
        allowHttp: !production || allowHttp === "1",
        secureCookie: production && allowHttp !== "1"
    };
}
