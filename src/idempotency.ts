import { createHash } from "node:crypto";
import { canonicalJson } from "./confirm";

const NAMESPACE = Buffer.from("5f1c3d2e8a7b4c6d9e0f1a2b3c4d5e6f", "hex");

/**
 * The X-Idempotency-Key sent when the agent omits idempotency_key: a UUIDv5 over
 * the tool, the account and the canonical arguments. An agent that retries after a
 * timeout sends identical arguments, so Yuno sees the same key and does not charge,
 * refund or capture twice. A deliberate second identical operation needs its own key.
 */
export function derivedIdempotencyKey(method: string, accountCode: string, args: unknown): string {
  const digest = createHash("sha1")
    .update(NAMESPACE)
    .update(`${method}\n${accountCode}\n${canonicalJson(args)}`)
    .digest();
  digest[6] = (digest[6] & 0x0f) | 0x50;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const hex = digest.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
