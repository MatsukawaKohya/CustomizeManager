import { runServer } from "./server.mjs";

const args = process.argv.slice(2);
if (args.length !== 2 || args[0] !== "--home") {
    process.stderr.write("常駐起動には --home と配置フォルダーが必要です。\n");
    process.exitCode = 1;
} else {
    runServer(args[1]).catch((error) => {
        process.stderr.write(`${error.message}\n`);
        process.exitCode = 1;
    });
}
