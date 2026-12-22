// Runs the real command against DexTrading's live server, the way an assistant does: npm run test:live
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const args = process.argv.slice(2); // another command to test, for example: docker run -i --rm dextrading-mcp
const [file, ...rest] = args.length ? args : [process.execPath, fileURLToPath(new URL("../bin/dextrading-mcp.js", import.meta.url))];
const child = spawn(file, rest, { stdio: ["pipe", "pipe", "inherit"] });
const waiting = new Map();
let buffer = "";
child.stdout.setEncoding("utf8").on("data", (chunk) => {
  buffer += chunk;
  const lines = buffer.split("\n");
  buffer = lines.pop();
  for (const line of lines) {
    const answer = JSON.parse(line);
    waiting.get(answer.id)(answer);
  }
});
let id = 0;
const ask = (method, params) =>
  new Promise((resolve) => {
    waiting.set(++id, resolve);
    child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
  });
const call = async (name, input) => {
  const { result } = await ask("tools/call", { name, arguments: input });
  assert.ok(!result.isError, `${name}: ${result.content[0].text}`);
  console.log(`ok ${name}`);
  return JSON.parse(result.content[0].text);
};

const { result: hello } = await ask("initialize", { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "live-test", version: "1" } });
assert.equal(hello.serverInfo.name, "dextrading");
child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n');
const { result: list } = await ask("tools/list");
assert.ok(list.tools.length >= 7);
assert.ok(list.tools.every((tool) => tool.annotations.readOnlyHint === true));
const { result: prompts } = await ask("prompts/list");
assert.ok(prompts.prompts.length > 0);

const { traders } = await call("find_traders_to_copy", { chain: "solana", limit: 3 });
const wallets = traders.map((trader) => trader.wallet);
await Promise.all([
  call("trader_report_card", { wallet: wallets[0], chain: "solana" }),
  call("compare_traders", { wallets: wallets.slice(0, 2), chain: "solana" }),
  call("build_copy_squad", { chain: "solana" }),
  call("smart_money_buying_now", { chain: "solana", limit: 3 }),
  call("narratives_now", { chain: "solana", limit: 3 }),
  call("narrative_traders_to_copy", { chain: "solana" }),
]);
child.stdin.end();
const code = await new Promise((resolve) => child.on("close", resolve));
assert.equal(code, 0);
console.log(`all ${list.tools.length} tools answer through the command`);
