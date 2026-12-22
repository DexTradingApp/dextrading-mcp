#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { Bridge, check, run, serverUrl } from "../src/bridge.js";

const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

const HELP = `dextrading-mcp ${version}
DexTrading's free, read-only MCP server for AI assistants that start MCP servers as a local command (stdio).
Every request goes to https://dextrading.com/api/mcp. No account and no API key.

Usage
  dextrading-mcp            start the server (your AI assistant does this)
  dextrading-mcp --check    test the connection and list the tools
  dextrading-mcp --version
  dextrading-mcp --help

Setup: https://github.com/DexTradingApp/dextrading-mcp#setup`;

async function main(args) {
  if (args.length > 1) throw new Error(`One option at a time. See dextrading-mcp --help`);
  const [option] = args;
  if (option === "--help" || option === "-h") return console.log(HELP);
  if (option === "--version" || option === "-v") return console.log(version);
  if (option !== undefined && option !== "--check") throw new Error(`Unknown option: ${option}. See dextrading-mcp --help`);

  const bridge = new Bridge({ url: serverUrl(process.env.DEXTRADING_MCP_URL), version });
  if (option === "--check") return console.log(await check(bridge));
  if (process.stdin.isTTY) console.error("dextrading-mcp is running and waits for an AI assistant on standard input. Ctrl+C stops it; --help shows the setup.");
  await run(bridge);
}

main(process.argv.slice(2)).catch((error) => {
  console.error(`dextrading-mcp: ${error.message}`);
  process.exitCode = 1;
});
