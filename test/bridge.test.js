import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { Bridge, DEFAULT_URL, serverUrl } from "../src/bridge.js";

const BIN = fileURLToPath(new URL("../bin/dextrading-mcp.js", import.meta.url));
let server;
let url;
let seen;
let respond;

const echo = (message, response) => {
  const result = message.method === "initialize" ? { protocolVersion: "2025-06-18", serverInfo: { name: "fake", version: "1" } } : { method: message.method, params: message.params };
  response.setHeader("content-type", "application/json");
  response.end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result }));
};

before(async () => {
  server = createServer(async (request, response) => {
    let body = "";
    for await (const chunk of request) body += chunk;
    const message = JSON.parse(body);
    seen.push({ message, headers: request.headers, httpMethod: request.method });
    respond(message, response, seen.length);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${server.address().port}/api/mcp`;
});
after(() => {
  server.closeAllConnections();
  server.close();
});
beforeEach(() => {
  seen = [];
  respond = echo;
});

const bridge = (options) => new Bridge({ url, version: "9.9.9", retryDelayMs: 5, ...options });
const request = (id, method, params) => ({ jsonrpc: "2.0", id, method, params });

/** Runs the real command with these lines on standard input; the input then closes. */
function command(input, args = []) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [BIN, ...args], { env: { ...process.env, DEXTRADING_MCP_URL: url } });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => (stdout += chunk));
    child.stderr.setEncoding("utf8").on("data", (chunk) => (stderr += chunk));
    child.on("close", (code) => resolve({ code, stdout, stderr, answers: stdout.split("\n").filter(Boolean) }));
    child.stdin.end(input);
  });
}

test("a request is posted as it is and its answer comes back", async () => {
  const message = request(7, "tools/call", { name: "narratives_now", arguments: { chain: "solana" } });
  const answer = await bridge().answer(message);
  assert.deepEqual(answer, { jsonrpc: "2.0", id: 7, result: { method: "tools/call", params: message.params } });
  assert.equal(seen[0].httpMethod, "POST");
  assert.deepEqual(seen[0].message, message);
  assert.match(seen[0].headers["user-agent"], /^dextrading-mcp\/9\.9\.9 /);
});

test("after initialize every request names the agreed protocol version", async () => {
  const b = bridge();
  await b.answer(request(1, "initialize", { protocolVersion: "2025-06-18" }));
  await b.answer(request(2, "tools/list"));
  assert.equal(seen[0].headers["mcp-protocol-version"], undefined);
  assert.equal(seen[1].headers["mcp-protocol-version"], "2025-06-18");
});

test("ping is answered here; notifications and client replies get no answer", async () => {
  const b = bridge();
  assert.deepEqual(await b.answer(request("p", "ping")), { jsonrpc: "2.0", id: "p", result: {} });
  assert.equal(await b.answer({ jsonrpc: "2.0", method: "notifications/initialized" }), null);
  assert.equal(await b.answer({ jsonrpc: "2.0", id: 3, result: {} }), null);
  assert.equal(seen.length, 0);
});

test("broken input gets a JSON-RPC error", async () => {
  const b = bridge();
  assert.equal((await b.answerLine("{nope")).error.code, -32700);
  assert.equal((await b.answerLine("42")).error.code, -32600);
  assert.equal((await b.answerLine("[]")).error.code, -32600);
  assert.equal((await b.answerLine('{"jsonrpc":"2.0","id":1}')).error.code, -32600);
  assert.equal(seen.length, 0);
});

test("a batch gets one array of answers", async () => {
  const answers = await bridge().answer([request(1, "tools/list"), { jsonrpc: "2.0", method: "notifications/initialized" }, request(2, "ping")]);
  assert.deepEqual(answers.map((a) => a.id), [1, 2]);
});

test("a 503 is tried once more", async () => {
  respond = (message, response, count) => (count === 1 ? response.writeHead(503).end("busy") : echo(message, response));
  const answer = await bridge().answer(request(1, "tools/list"));
  assert.equal(answer.result.method, "tools/list");
  assert.equal(seen.length, 2);
});

test("a server that stays down: tool calls say so in the result, other requests get an error", async () => {
  respond = (_message, response) => response.writeHead(502).end("<html>");
  const call = await bridge().answer(request(1, "tools/call", { name: "narratives_now" }));
  assert.equal(call.result.isError, true);
  assert.match(call.result.content[0].text, /busy \(HTTP 502\)/);
  const list = await bridge().answer(request(2, "tools/list"));
  assert.equal(list.error.code, -32000);
  assert.equal(seen.length, 4);
});

test("no connection", async () => {
  const answer = await bridge({ url: "http://127.0.0.1:1/" }).answer(request(1, "tools/call", {}));
  assert.match(answer.result.content[0].text, /can't be reached/);
});

test("429 and a refusal are passed on without another try", async () => {
  respond = (_message, response) => response.writeHead(429).end("");
  assert.match((await bridge().answer(request(1, "tools/list"))).error.message, /Too many requests/);
  respond = (_message, response) => response.writeHead(413).end('{"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Request too large"}}');
  const refused = await bridge().answer(request(2, "tools/list"));
  assert.equal(refused.id, 2);
  assert.match(refused.error.message, /Request too large/);
  assert.equal(seen.length, 2);
});

test("an answer to another request, a web page or a redirect is never passed on", async () => {
  respond = (_message, response) => response.end('{"jsonrpc":"2.0","id":99,"result":{}}');
  assert.match((await bridge().answer(request(1, "tools/list"))).error.message, /can't be read/);
  respond = (_message, response) => response.end("<html>hello</html>");
  assert.match((await bridge().answer(request(1, "tools/list"))).error.message, /can't be read/);
  respond = (_message, response) => response.writeHead(307, { location: DEFAULT_URL }).end();
  assert.ok((await bridge().answer(request(1, "tools/list"))).error);
});

test("a slow server ends in a clear message", async () => {
  respond = () => {};
  const answer = await bridge({ timeoutMs: 60 }).answer(request(1, "tools/call", {}));
  assert.match(answer.result.content[0].text, /didn't answer within/);
  assert.equal(seen.length, 1);
});

test("a cancelled request gets no answer", async () => {
  respond = () => {};
  const b = bridge();
  const waiting = b.answer(request("slow", "tools/call", {}));
  while (!seen.length) await new Promise((resolve) => setTimeout(resolve, 5));
  await b.answer({ jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: "slow" } });
  assert.equal(await waiting, null);
});

test("only https, or http on this computer", () => {
  assert.equal(serverUrl(undefined), DEFAULT_URL);
  assert.equal(serverUrl("http://localhost:3000/api/mcp"), "http://localhost:3000/api/mcp");
  assert.throws(() => serverUrl("http://example.com/api/mcp"), /https/);
  assert.throws(() => serverUrl("file:///etc/passwd"), /https/);
  assert.throws(() => serverUrl("nonsense"), /not a web address/);
});

test("the command: one line out per request, nothing else on standard output, all answered before it ends", async () => {
  respond = (message, response) => setTimeout(() => echo(message, response), 80);
  const odd = "line\u2028separator é 🐸";
  const input = [request(1, "initialize", {}), { jsonrpc: "2.0", method: "notifications/initialized" }, request(2, "tools/call", { odd })].map((m) => JSON.stringify(m)).join("\n");
  const { code, answers, stderr } = await command(`${input}\r\n\n`);
  assert.equal(code, 0);
  assert.equal(stderr, "");
  assert.equal(answers.length, 2);
  assert.equal(answers.map((a) => JSON.parse(a)).find((a) => a.id === 2).result.params.odd, odd);
});

test("the command: --version, --help, --check and an unknown option", async () => {
  assert.match((await command("", ["--version"])).stdout, /^\d+\.\d+\.\d+\n$/);
  assert.match((await command("", ["--help"])).stdout, /read-only/);
  respond = (message, response) => (message.method === "tools/list" ? response.end(JSON.stringify({ jsonrpc: "2.0", id: message.id, result: { tools: [{ name: "a", title: "A" }] } })) : echo(message, response));
  assert.match((await command("", ["--check"])).stdout, /Connected: fake 1[^]*a: A/);
  const wrong = await command("", ["--nope"]);
  assert.equal(wrong.code, 1);
  assert.match(wrong.stderr, /Unknown option/);
});
