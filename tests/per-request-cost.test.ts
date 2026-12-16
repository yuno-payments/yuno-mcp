import { describe, expect, it } from "@rstest/core";
import { performance } from "node:perf_hooks";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { initializeYunoMCP } from "../src/index";

// remote-yuno-mcp is stateless: every HTTP request builds a server, and a client
// session's initialize, tools/list and tools/call are three separate requests.
async function serve(publicApiKey: string, mode?: "read-only" | "full", accountCode = "acct") {
  const result = await initializeYunoMCP({ accountCode, publicApiKey, privateSecretKey: "secret", mode });
  if (!result?.yunoMCP) throw new Error("initializeYunoMCP failed");
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test-client", version: "0.0.0" });
  await Promise.all([client.connect(clientTransport), result.yunoMCP.connect(serverTransport)]);
  return client;
}

// The server's side only, as remote-yuno-mcp sees it: a fresh server answers one
// raw JSON-RPC request. An SDK Client would add its own response validation.
async function answerOne(method: string, params: Record<string, unknown>, accountCode: string) {
  const result = await initializeYunoMCP({ accountCode, publicApiKey: "prod_key", privateSecretKey: "secret" });
  if (!result?.yunoMCP) throw new Error("initializeYunoMCP failed");
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await result.yunoMCP.connect(serverTransport);
  const reply = new Promise((resolve) => {
    clientTransport.onmessage = resolve;
  });
  await clientTransport.start();
  await clientTransport.send({ jsonrpc: "2.0", id: 1, method, params });
  await reply;
}

describe("per-request cost", () => {
  it("builds a server and answers tools/list in under 10 ms once warm", async () => {
    await answerOne("tools/list", {}, "warm-up");

    const runs = 20;
    const start = performance.now();
    for (let i = 0; i < runs; i++) {
      await answerOne("tools/list", {}, `acct-${String(i)}`);
    }
    const perRequest = (performance.now() - start) / runs;

    expect(perRequest).toBeLessThan(10);
  });

  it("serves every account the same tools/list", async () => {
    const first = await (await serve("sandbox_key", "full", "acct-a")).listTools();
    const second = await (await serve("sandbox_key", "full", "acct-b")).listTools();

    expect(second).toEqual(first);
  });

  it("still adds confirm_token on production and only there", async () => {
    const prod = await (await serve("prod_key")).listTools();
    const sandbox = await (await serve("sandbox_key")).listTools();
    const refund = (listed: typeof prod) => listed.tools.find((tool) => tool.name === "paymentRefund");

    expect(Object.keys(refund(prod)?.inputSchema.properties ?? {})).toContain("confirm_token");
    expect(Object.keys(refund(sandbox)?.inputSchema.properties ?? {})).not.toContain("confirm_token");
  });

  it("still lists fewer tools in read-only mode", async () => {
    const full = await (await serve("sandbox_key", "full")).listTools();
    const readOnly = await (await serve("sandbox_key", "read-only")).listTools();

    expect(readOnly.tools.length).toBeLessThan(full.tools.length);
    expect(readOnly.tools.map((tool) => tool.name)).not.toContain("paymentRefund");
  });
});
