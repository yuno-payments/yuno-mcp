import { afterEach, describe, expect, it } from "@rstest/core";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { initializeYunoMCP } from "../src";
import { YunoClient } from "../src/client";

const PAYMENT_ID = "11111111-2222-4333-8444-555555555555";
const TRANSACTION_ID = "66666666-7777-4888-9999-aaaaaaaaaaaa";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function recordIdempotencyKeys(): string[] {
  const keys: string[] = [];
  globalThis.fetch = (async (_url: string, init?: RequestInit) => {
    const headers = (init?.headers ?? {}) as Record<string, string>;
    keys.push(headers["x-idempotency-key"]);
    return new Response(JSON.stringify({ id: PAYMENT_ID, status: "SUCCEEDED" }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return keys;
}

async function connect(publicApiKey: string): Promise<Client> {
  const initialized = await initializeYunoMCP({ accountCode: "acct-1", publicApiKey, privateSecretKey: "secret" });
  const [serverSide, clientSide] = InMemoryTransport.createLinkedPair();
  await initialized!.yunoMCP.connect(serverSide);
  const client = new Client({ name: "retry-safety-test", version: "0" });
  await client.connect(clientSide);
  return client;
}

const payment = {
  description: "Retry safety",
  country: "CO",
  merchant_order_id: "order-42",
  amount: { currency: "COP", value: 1000 },
  workflow: "DIRECT",
  payment_method: { type: "CARD", vaulted_token: "77777777-8888-4999-aaaa-bbbbbbbbbbbb" },
};

describe("a retried call without idempotency_key", () => {
  it("sends the same key twice for identical paymentCreate arguments", async () => {
    const keys = recordIdempotencyKeys();
    const client = await connect("sandbox_key");
    await client.callTool({ name: "paymentCreate", arguments: { payment } });
    await client.callTool({ name: "paymentCreate", arguments: { payment } });
    expect(keys).toHaveLength(2);
    expect(keys[0]).toMatch(UUID);
    expect(keys[1]).toBe(keys[0]);
  });

  it("sends a different key when the arguments differ", async () => {
    const keys = recordIdempotencyKeys();
    const client = await connect("sandbox_key");
    await client.callTool({ name: "paymentCreate", arguments: { payment } });
    await client.callTool({ name: "paymentCreate", arguments: { payment: { ...payment, merchant_order_id: "order-43" } } });
    expect(keys[1]).not.toBe(keys[0]);
  });

  it("does not share a key between paymentCreate and paymentAuthorize", async () => {
    const keys = recordIdempotencyKeys();
    const client = await connect("sandbox_key");
    await client.callTool({ name: "paymentCreate", arguments: { payment } });
    await client.callTool({ name: "paymentAuthorize", arguments: { payment } });
    expect(keys[1]).not.toBe(keys[0]);
  });

  it("sends the same key twice for an identical paymentRefund", async () => {
    const keys = recordIdempotencyKeys();
    const client = await connect("sandbox_key");
    const args = { payment_id: PAYMENT_ID, transaction_id: TRANSACTION_ID, body: { merchant_reference: "refund-42", amount: { currency: "COP", value: 500 } } };
    await client.callTool({ name: "paymentRefund", arguments: args });
    await client.callTool({ name: "paymentRefund", arguments: args });
    expect(keys[0]).toMatch(UUID);
    expect(keys[1]).toBe(keys[0]);
  });

  it("passes an explicit idempotency_key through unchanged", async () => {
    const keys = recordIdempotencyKeys();
    const client = await connect("sandbox_key");
    const explicit = "b6b6b6b6-b6b6-4b6b-b6b6-b6b6b6b6b6b6";
    await client.callTool({ name: "paymentCreate", arguments: { payment, idempotency_key: explicit } });
    expect(keys).toEqual([explicit]);
  });

  it("makes a replayed production confirm_token resend the same key", async () => {
    const keys = recordIdempotencyKeys();
    const client = await connect("prod_key");
    const args = { payment_id: PAYMENT_ID, transaction_id: TRANSACTION_ID, body: { merchant_reference: "refund-42", amount: { currency: "COP", value: 500 } } };
    const preview = await client.callTool({ name: "paymentRefund", arguments: args });
    const confirmToken = (preview.structuredContent as { confirm_token: string }).confirm_token;
    await client.callTool({ name: "paymentRefund", arguments: { ...args, confirm_token: confirmToken } });
    await client.callTool({ name: "paymentRefund", arguments: { ...args, confirm_token: confirmToken } });
    expect(keys).toHaveLength(2);
    expect(keys[1]).toBe(keys[0]);
  });
});

describe("a Yuno API that does not answer", () => {
  it("fails within the request timeout and tells the agent to look the operation up before retrying", async () => {
    globalThis.fetch = ((_url: string, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
      })) as typeof fetch;
    const client = YunoClient.initialize({ accountCode: "acct-1", publicApiKey: "sandbox_key", privateSecretKey: "secret", requestTimeoutMs: 50 });
    const started = Date.now();
    const failure = await client.payments.retrieve(PAYMENT_ID).then(
      () => undefined,
      (error: Error) => error,
    );
    expect(Date.now() - started).toBeLessThan(2000);
    expect(failure?.message).toBe(
      "Yuno API did not answer within 0.05 s (GET /payments/11111111-2222-4333-8444-555555555555). The operation may still have completed: look it up before retrying.",
    );
  });
});
