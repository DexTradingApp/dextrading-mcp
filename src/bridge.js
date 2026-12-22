// The bridge between an AI assistant that speaks MCP over standard input/output and DexTrading's MCP server, which
// answers over HTTPS. One JSON-RPC message per line comes in, is posted to the server, and its answer goes out as one line.
// It reads no files, keeps no data and sends nothing but those messages.

import { setTimeout as sleep } from "node:timers/promises";

export const DEFAULT_URL = "https://dextrading.com/api/mcp";

const TIMEOUT_MS = 60_000;
const RETRY_DELAY_MS = 1_000;
const RETRY_STATUS = new Set([502, 503, 504]);
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** The server's address: https only, or http on this computer for development (DEXTRADING_MCP_URL). */
export function serverUrl(value) {
  if (!value) return DEFAULT_URL;
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("DEXTRADING_MCP_URL is not a web address");
  }
  if (url.protocol === "https:" || (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname))) return url.href;
  throw new Error("DEXTRADING_MCP_URL must start with https://");
}

const isObject = (value) => typeof value === "object" && value !== null && !Array.isArray(value);
const rpcError = (id, code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });

/** A request that got no answer. A tool call says so in its result, so the assistant can read it and tell the user. */
function failure({ id, method }, text) {
  if (method === "tools/call") return { jsonrpc: "2.0", id, result: { content: [{ type: "text", text }], isError: true } };
  return rpcError(id, -32000, text);
}

export class Bridge {
  #url;
  #userAgent;
  #timeoutMs;
  #retryDelayMs;
  #protocolVersion = null;
  #running = new Map();

  constructor({ url = DEFAULT_URL, version, timeoutMs = TIMEOUT_MS, retryDelayMs = RETRY_DELAY_MS }) {
    this.#url = url;
    this.#userAgent = `dextrading-mcp/${version} (+https://dextrading.com/mcp)`;
    this.#timeoutMs = timeoutMs;
    this.#retryDelayMs = retryDelayMs;
  }

  /** The answer to one line of input as an object, or null when it gets none. */
  async answerLine(line) {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return rpcError(null, -32700, "Parse error");
    }
    return this.answer(message);
  }

  /** The answer to one message or batch, or null for notifications and for the client's own replies. */
  async answer(message) {
    if (Array.isArray(message)) {
      if (message.length === 0) return rpcError(null, -32600, "Invalid request");
      const answers = (await Promise.all(message.map((m) => (Array.isArray(m) ? rpcError(null, -32600, "Invalid request") : this.answer(m))))).filter(Boolean);
      return answers.length ? answers : null;
    }
    if (!isObject(message)) return rpcError(null, -32600, "Invalid request");
    const { id, method, params } = message;
    if (typeof method !== "string") return "result" in message || "error" in message ? null : rpcError(id ?? null, -32600, "Invalid request");
    if (id === undefined || id === null) {
      // The server keeps no session, so notifications stop here. A cancelled request is dropped.
      if (method === "notifications/cancelled") this.#running.get(params?.requestId)?.abort();
      return null;
    }
    if (method === "ping") return { jsonrpc: "2.0", id, result: {} };

    const cancel = new AbortController();
    this.#running.set(id, cancel);
    try {
      const reply = await this.#send(message, cancel.signal);
      if (cancel.signal.aborted) return null;
      if (method === "initialize" && typeof reply.result?.protocolVersion === "string") this.#protocolVersion = reply.result.protocolVersion;
      return reply;
    } finally {
      if (this.#running.get(id) === cancel) this.#running.delete(id);
    }
  }

  /** Posts a request. Every tool only reads, so a request the server couldn't take is tried once more. */
  async #send(message, cancelled) {
    let problem;
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (attempt > 1) await sleep(this.#retryDelayMs, undefined, { signal: cancelled }).catch(() => {});
      if (cancelled.aborted) return failure(message, "Cancelled");
      const timeout = AbortSignal.timeout(this.#timeoutMs);
      try {
        const response = await fetch(this.#url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            accept: "application/json, text/event-stream",
            "user-agent": this.#userAgent,
            ...(this.#protocolVersion && message.method !== "initialize" ? { "mcp-protocol-version": this.#protocolVersion } : {}),
          },
          body: JSON.stringify(message),
          redirect: "error",
          signal: AbortSignal.any([cancelled, timeout]),
        });
        const text = await response.text();
        if (RETRY_STATUS.has(response.status)) {
          problem = `DexTrading's server is busy (HTTP ${response.status}). Try again in a minute.`;
          continue;
        }
        return this.#read(message, response.status, text);
      } catch {
        if (timeout.aborted) return failure(message, `DexTrading's server didn't answer within ${Math.round(this.#timeoutMs / 1000)} seconds. Try again in a minute.`);
        problem = "DexTrading's server can't be reached. Check the internet connection and try again.";
      }
    }
    return failure(message, problem);
  }

  /** The server's reply to this very request; anything else becomes an error the client can match to it. */
  #read(message, status, text) {
    let reply;
    try {
      reply = JSON.parse(text);
    } catch {
      reply = null;
    }
    if (isObject(reply) && reply.id === message.id && ("result" in reply || isObject(reply.error))) return reply;
    if (status === 429) return failure(message, "Too many requests. Try again in a minute.");
    if (isObject(reply?.error) && typeof reply.error.message === "string") return failure(message, `DexTrading's server refused the request: ${reply.error.message}`);
    return failure(message, `DexTrading's server gave an answer that can't be read (HTTP ${status}).`);
  }
}

/** Splits a stream into lines at "\n" only: JSON text may hold other line separators (U+2028), which readline splits at. */
async function* lines(input) {
  input.setEncoding("utf8");
  let rest = "";
  for await (const chunk of input) {
    const parts = (rest + chunk).split("\n");
    rest = parts.pop();
    yield* parts;
  }
  if (rest) yield rest;
}

/** Serves until the input closes, and answers what is still running before it returns. */
export async function run(bridge, input = process.stdin, output = process.stdout) {
  let open = true;
  // The assistant closed its end: nobody reads the answers any more.
  output.on("error", () => {
    open = false;
    input.destroy();
  });
  const running = new Set();
  try {
    for await (const line of lines(input)) {
      if (!line.trim()) continue;
      const job = bridge.answerLine(line).then((answer) => {
        if (answer && open) output.write(`${JSON.stringify(answer)}\n`);
      });
      running.add(job);
      job.finally(() => running.delete(job));
    }
  } catch (error) {
    if (open) throw error;
  }
  await Promise.all(running);
}

/** What --check prints: the server's version and its tools. Throws when the server doesn't answer. */
export async function check(bridge) {
  const ask = async (id, method, params) => {
    const { result, error } = await bridge.answer({ jsonrpc: "2.0", id, method, params });
    if (error) throw new Error(error.message);
    return result;
  };
  const { serverInfo, protocolVersion } = await ask(1, "initialize", {
    protocolVersion: "2025-11-25",
    capabilities: {},
    clientInfo: { name: "dextrading-mcp --check", version: "1" },
  });
  const { tools } = await ask(2, "tools/list");
  return [`Connected: ${serverInfo.title ?? serverInfo.name} ${serverInfo.version}, MCP ${protocolVersion}`, ...tools.map((tool) => `  ${tool.name}: ${tool.title}`)].join("\n");
}
