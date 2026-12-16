import z from "zod";
import {
  paymentCancelSchema,
  paymentCaptureAuthorizationSchema,
  paymentCreateSchema,
  paymentRefundSchema,
  paymentCancelOrRefundSchema,
  yunoPaymentOutputSchema,
  yunoPaymentListOutputSchema,
} from "../../schemas";
import { derivedIdempotencyKey } from "../../idempotency";
import type { HandlerContext, Output, Tool } from "../../types";
import type {
  PaymentCancelSchema,
  PaymentCaptureAuthorizationSchema,
  PaymentCreateBody,
  PaymentCreateSchema,
  PaymentCancelOrRefundSchema,
  PaymentRefundSchema,
  YunoPayment,
} from "./types";

export const paymentCreateTool = {
  method: "paymentCreate",
  description: "Create a new payment in Yuno.",
  annotations: { openWorldHint: true, readOnlyHint: false, title: "Create Payment", destructiveHint: false, idempotentHint: false },
  schema: paymentCreateSchema,
  outputSchema: yunoPaymentOutputSchema,
  handler:
    <TType extends "object" | "text">({ yunoClient, type }: HandlerContext<TType>) =>
    async ({ payment, idempotency_key: idempotencyKey }: PaymentCreateSchema): Promise<Output<TType, YunoPayment>> => {
      const paymentWithAccount = {
        ...payment,
        account_id: payment.account_id || yunoClient.accountCode,
      } satisfies PaymentCreateBody;
      const finalIdempotencyKey = idempotencyKey || derivedIdempotencyKey("paymentCreate", yunoClient.accountCode, { payment });
      const { body: paymentResponse, status, headers } = await yunoClient.payments.create(paymentWithAccount, finalIdempotencyKey);

      if (type === "text") {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(paymentResponse, null, 4),
            },
            {
              type: "text" as const,
              text: `Response Headers (HTTP ${String(status)}):\n${JSON.stringify(headers, null, 4)}`,
            },
          ],
        } as Output<TType, YunoPayment>;
      }

      return {
        content: [
          {
            type: "object" as const,
            object: paymentResponse,
          },
          {
            type: "text" as const,
            text: `Response Headers (HTTP ${String(status)}):\n${JSON.stringify(headers, null, 4)}`,
          },
        ],
      } as Output<TType, YunoPayment>;
    },
} as const satisfies Tool;

export const paymentRetrieveTool = {
  method: "paymentRetrieve",
  description: "Retrieve a payment by ID in Yuno.",
  annotations: { openWorldHint: true, title: "Retrieve Payment", readOnlyHint: true, destructiveHint: false },
  schema: z.object({
    payment_id: z.string().describe("The unique identifier of the payment"),
  }),
  outputSchema: yunoPaymentOutputSchema,
  handler:
    <TType extends "object" | "text">({ yunoClient, type }: HandlerContext<TType>) =>
    async ({ payment_id }: { payment_id: string }): Promise<Output<TType, YunoPayment>> => {
      const { body: payment, status, headers } = await yunoClient.payments.retrieve(payment_id);

      if (type === "text") {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(payment, null, 4),
            },
            {
              type: "text" as const,
              text: `Response Headers (HTTP ${String(status)}):\n${JSON.stringify(headers, null, 4)}`,
            },
          ],
        } as Output<TType, YunoPayment>;
      }

      return {
        content: [
          {
            type: "object" as const,
            object: payment,
          },
          {
            type: "text" as const,
            text: `Response Headers (HTTP ${String(status)}):\n${JSON.stringify(headers, null, 4)}`,
          },
        ],
      } as Output<TType, YunoPayment>;
    },
} as const satisfies Tool;

export const paymentRetrieveByMerchantOrderIdTool = {
  method: "paymentRetrieveByMerchantOrderId",
  description: "Retrieve payments by merchant order ID in Yuno.",
  annotations: { openWorldHint: true, title: "Retrieve Payment by Merchant Order ID", readOnlyHint: true, destructiveHint: false },
  schema: z.object({
    merchant_order_id: z.string().describe("The unique identifier of the order for the payment (merchant_order_id)"),
  }),
  outputSchema: yunoPaymentListOutputSchema,
  handler:
    <TType extends "object" | "text">({ yunoClient, type }: HandlerContext<TType>) =>
    async ({ merchant_order_id }: { merchant_order_id: string }): Promise<Output<TType, { items: YunoPayment[] }>> => {
      const { body: payments, status, headers } = await yunoClient.payments.retrieveByMerchantOrderId(merchant_order_id);

      if (type === "text") {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(payments, null, 4),
            },
            {
              type: "text" as const,
              text: `Response Headers (HTTP ${String(status)}):\n${JSON.stringify(headers, null, 4)}`,
            },
          ],
        } as Output<TType, { items: YunoPayment[] }>;
      }

      return {
        content: [
          {
            type: "object" as const,
            object: { items: payments ?? [] },
          },
          {
            type: "text" as const,
            text: `Response Headers (HTTP ${String(status)}):\n${JSON.stringify(headers, null, 4)}`,
          },
        ],
      } as Output<TType, { items: YunoPayment[] }>;
    },
} as const satisfies Tool;

export const paymentRefundTool = {
  method: "paymentRefund",
  description: "Refund a payment in Yuno.",
  annotations: { openWorldHint: true, readOnlyHint: false, title: "Refund Payment", destructiveHint: true, idempotentHint: false },
  schema: z.object({
    payment_id: z.string().min(36).max(64).describe("The unique identifier of the payment (MIN 36, MAX 64 characters)"),
    transaction_id: z.string().min(36).max(64).describe("The unique identifier of the transaction (MIN 36, MAX 64 characters)"),
    body: paymentRefundSchema,
    idempotency_key: z.string().uuid().optional().describe("Unique key to prevent duplicate refunds. Must be a UUID (e.g. 550e8400-e29b-41d4-a716-446655440000); omit it and one is derived from the other arguments, so a retry with identical arguments runs once."),
  }),
  outputSchema: yunoPaymentOutputSchema,
  handler:
    <TType extends "object" | "text">({ yunoClient, type }: HandlerContext<TType>) =>
    async ({
      payment_id: paymentId,
      transaction_id: transactionId,
      body,
      idempotency_key: idempotencyKey,
    }: {
      payment_id: string;
      transaction_id: string;
      body: PaymentRefundSchema;
      idempotency_key: string;
    }): Promise<Output<TType, YunoPayment>> => {
      const finalIdempotencyKey = idempotencyKey || derivedIdempotencyKey("paymentRefund", yunoClient.accountCode, { payment_id: paymentId, transaction_id: transactionId, body });
      const { body: refundResponse, status, headers } = await yunoClient.payments.refund(paymentId, transactionId, body, finalIdempotencyKey);

      if (type === "text") {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(refundResponse, null, 4),
            },
            {
              type: "text" as const,
              text: `Response Headers (HTTP ${String(status)}):\n${JSON.stringify(headers, null, 4)}`,
            },
          ],
        } as Output<TType, YunoPayment>;
      }

      return {
        content: [
          {
            type: "object" as const,
            object: refundResponse,
          },
          {
            type: "text" as const,
            text: `Response Headers (HTTP ${String(status)}):\n${JSON.stringify(headers, null, 4)}`,
          },
        ],
      } as Output<TType, YunoPayment>;
    },
} as const satisfies Tool;

export const paymentCancelOrRefundTool = {
  method: "paymentCancelOrRefund",
  description: "Cancel or refund a payment in Yuno.",
  annotations: { openWorldHint: true, readOnlyHint: false, title: "Cancel or Refund Payment", destructiveHint: true, idempotentHint: false },
  schema: z.object({
    payment_id: z.string().min(36).max(64).describe("The unique identifier of the payment (MIN 36, MAX 64 characters)"),
    body: paymentCancelOrRefundSchema,
    idempotency_key: z.string().uuid().optional().describe("Unique key to prevent duplicate refunds. Must be a UUID (e.g. 550e8400-e29b-41d4-a716-446655440000); omit it and one is derived from the other arguments, so a retry with identical arguments runs once."),
  }),
  outputSchema: yunoPaymentOutputSchema,
  handler:
    <TType extends "object" | "text">({ yunoClient, type }: HandlerContext<TType>) =>
    async ({
      payment_id: paymentId,
      body,
      idempotency_key: idempotencyKey,
    }: {
      payment_id: string;
      body: PaymentCancelOrRefundSchema;
      idempotency_key: string;
    }): Promise<Output<TType, YunoPayment>> => {
      const finalIdempotencyKey = idempotencyKey || derivedIdempotencyKey("paymentCancelOrRefund", yunoClient.accountCode, { payment_id: paymentId, body });
      const { body: cancelOrRefundBody, status, headers } = await yunoClient.payments.cancelOrRefund(paymentId, body, finalIdempotencyKey);

      if (type === "text") {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(cancelOrRefundBody, null, 4),
            },
            {
              type: "text" as const,
              text: `Response Headers (HTTP ${String(status)}):\n${JSON.stringify(headers, null, 4)}`,
            },
          ],
        } as Output<TType, YunoPayment>;
      }

      return {
        content: [
          {
            type: "object" as const,
            object: cancelOrRefundBody,
          },
          {
            type: "text" as const,
            text: `Response Headers (HTTP ${String(status)}):\n${JSON.stringify(headers, null, 4)}`,
          },
        ],
      } as Output<TType, YunoPayment>;
    },
} as const satisfies Tool;

export const paymentCancelOrRefundWithTransactionTool = {
  method: "paymentCancelOrRefundWithTransaction",
  description: "Cancel or refund a payment with transaction in Yuno.",
  annotations: { openWorldHint: true, readOnlyHint: false, title: "Cancel or Refund Payment with Transaction", destructiveHint: true, idempotentHint: false },
  schema: z.object({
    payment_id: z.string().min(36).max(64).describe("The unique identifier of the payment (MIN 36, MAX 64 characters)"),
    transaction_id: z.string().min(36).max(64).describe("The unique identifier of the transaction (MIN 36, MAX 64 characters)"),
    body: paymentRefundSchema,
    idempotency_key: z.string().uuid().optional().describe("Unique key to prevent duplicate refunds. Must be a UUID (e.g. 550e8400-e29b-41d4-a716-446655440000); omit it and one is derived from the other arguments, so a retry with identical arguments runs once."),
  }),
  outputSchema: yunoPaymentOutputSchema,
  handler:
    <TType extends "object" | "text">({ yunoClient, type }: HandlerContext<TType>) =>
    async ({
      payment_id: paymentId,
      transaction_id: transactionId,
      body,
      idempotency_key: idempotencyKey,
    }: {
      payment_id: string;
      transaction_id: string;
      body: PaymentRefundSchema;
      idempotency_key: string;
    }): Promise<Output<TType, YunoPayment>> => {
      const finalIdempotencyKey = idempotencyKey || derivedIdempotencyKey("paymentCancelOrRefundWithTransaction", yunoClient.accountCode, { payment_id: paymentId, transaction_id: transactionId, body });
      const { body: cancelOrRefundWithTxBody, status, headers } = await yunoClient.payments.cancelOrRefundWithTransaction(paymentId, transactionId, body, finalIdempotencyKey);

      if (type === "text") {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(cancelOrRefundWithTxBody, null, 4),
            },
            {
              type: "text" as const,
              text: `Response Headers (HTTP ${String(status)}):\n${JSON.stringify(headers, null, 4)}`,
            },
          ],
        } as Output<TType, YunoPayment>;
      }

      return {
        content: [
          {
            type: "object" as const,
            object: cancelOrRefundWithTxBody,
          },
          {
            type: "text" as const,
            text: `Response Headers (HTTP ${String(status)}):\n${JSON.stringify(headers, null, 4)}`,
          },
        ],
      } as Output<TType, YunoPayment>;
    },
} as const satisfies Tool;

export const paymentCancelTool = {
  method: "paymentCancel",
  description: "Cancel a payment in Yuno.",
  annotations: { openWorldHint: true, readOnlyHint: false, title: "Cancel Payment", destructiveHint: true, idempotentHint: false },
  schema: z.object({
    payment_id: z.string().min(36).max(64).describe("The unique identifier of the payment (MIN 36, MAX 64 characters)"),
    transaction_id: z.string().min(36).max(64).describe("The unique identifier of the transaction (MIN 36, MAX 64 characters)"),
    body: paymentCancelSchema,
    idempotency_key: z.string().uuid().optional().describe("Unique key to prevent duplicate cancellations. Must be a UUID (e.g. 550e8400-e29b-41d4-a716-446655440000); omit it and one is derived from the other arguments, so a retry with identical arguments runs once."),
  }),
  outputSchema: yunoPaymentOutputSchema,
  handler:
    <TType extends "object" | "text">({ yunoClient, type }: HandlerContext<TType>) =>
    async ({
      payment_id: paymentId,
      transaction_id: transactionId,
      body,
      idempotency_key: idempotencyKey,
    }: {
      payment_id: string;
      transaction_id: string;
      body: PaymentCancelSchema;
      idempotency_key: string;
    }): Promise<Output<TType, YunoPayment>> => {
      const finalIdempotencyKey = idempotencyKey || derivedIdempotencyKey("paymentCancel", yunoClient.accountCode, { payment_id: paymentId, transaction_id: transactionId, body });
      const { body: cancelResponse, status, headers } = await yunoClient.payments.cancel(paymentId, transactionId, body, finalIdempotencyKey);

      if (type === "text") {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(cancelResponse, null, 4),
            },
            {
              type: "text" as const,
              text: `Response Headers (HTTP ${String(status)}):\n${JSON.stringify(headers, null, 4)}`,
            },
          ],
        } as Output<TType, YunoPayment>;
      }

      return {
        content: [
          {
            type: "object" as const,
            object: cancelResponse,
          },
          {
            type: "text" as const,
            text: `Response Headers (HTTP ${String(status)}):\n${JSON.stringify(headers, null, 4)}`,
          },
        ],
      } as Output<TType, YunoPayment>;
    },
} as const satisfies Tool;

export const paymentAuthorizeTool = {
  method: "paymentAuthorize",
  description: "Authorize a payment in Yuno.",
  annotations: { openWorldHint: true, readOnlyHint: false, title: "Authorize Payment", destructiveHint: false, idempotentHint: false },
  schema: paymentCreateSchema,
  outputSchema: yunoPaymentOutputSchema,
  handler:
    <TType extends "object" | "text">({ yunoClient, type }: HandlerContext<TType>) =>
    async ({
      payment,
      idempotency_key: idempotencyKey,
    }: {
      payment: PaymentCreateSchema["payment"];
      idempotency_key: string;
    }): Promise<Output<TType, YunoPayment>> => {
      const paymentWithAccount = {
        ...payment,
        account_id: payment.account_id || yunoClient.accountCode,
      };
      const finalIdempotencyKey = idempotencyKey || derivedIdempotencyKey("paymentAuthorize", yunoClient.accountCode, { payment });
      const { body: paymentResponse, status, headers } = await yunoClient.payments.authorize(paymentWithAccount, finalIdempotencyKey);

      if (type === "text") {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(paymentResponse, null, 4),
            },
            {
              type: "text" as const,
              text: `Response Headers (HTTP ${String(status)}):\n${JSON.stringify(headers, null, 4)}`,
            },
          ],
        } as Output<TType, YunoPayment>;
      }

      return {
        content: [
          {
            type: "object" as const,
            object: paymentResponse,
          },
          {
            type: "text" as const,
            text: `Response Headers (HTTP ${String(status)}):\n${JSON.stringify(headers, null, 4)}`,
          },
        ],
      } as Output<TType, YunoPayment>;
    },
} as const satisfies Tool;

export const paymentCaptureAuthorizationTool = {
  method: "paymentCaptureAuthorization",
  description: "Capture an authorized payment in Yuno.",
  annotations: { openWorldHint: true, readOnlyHint: false, title: "Capture Payment Authorization", destructiveHint: true, idempotentHint: false },
  schema: z.object({
    payment_id: z.string().min(36).max(64).describe("The unique identifier of the payment (MIN 36, MAX 64 characters)"),
    transaction_id: z.string().min(36).max(64).describe("The unique identifier of the transaction (MIN 36, MAX 64 characters)"),
    body: paymentCaptureAuthorizationSchema,
    idempotency_key: z.string().uuid().optional().describe("Unique key to prevent duplicate captures. Must be a UUID (e.g. 550e8400-e29b-41d4-a716-446655440000); omit it and one is derived from the other arguments, so a retry with identical arguments runs once."),
  }),
  outputSchema: yunoPaymentOutputSchema,
  handler:
    <TType extends "object" | "text">({ yunoClient, type }: HandlerContext<TType>) =>
    async ({
      payment_id: paymentId,
      transaction_id: transactionId,
      body,
      idempotency_key: idempotencyKey,
    }: {
      payment_id: string;
      transaction_id: string;
      body: PaymentCaptureAuthorizationSchema;
      idempotency_key: string;
    }): Promise<Output<TType, YunoPayment>> => {
      const finalIdempotencyKey = idempotencyKey || derivedIdempotencyKey("paymentCaptureAuthorization", yunoClient.accountCode, { payment_id: paymentId, transaction_id: transactionId, body });
      const { body: captureBody, status, headers } = await yunoClient.payments.captureAuthorization(paymentId, transactionId, body, finalIdempotencyKey);

      if (type === "text") {
        return {
          content: [
            {
              type: "text" as const,
              text: JSON.stringify(captureBody, null, 4),
            },
            {
              type: "text" as const,
              text: `Response Headers (HTTP ${String(status)}):\n${JSON.stringify(headers, null, 4)}`,
            },
          ],
        } as Output<TType, YunoPayment>;
      }

      return {
        content: [
          {
            type: "object" as const,
            object: captureBody,
          },
          {
            type: "text" as const,
            text: `Response Headers (HTTP ${String(status)}):\n${JSON.stringify(headers, null, 4)}`,
          },
        ],
      } as Output<TType, YunoPayment>;
    },
} as const satisfies Tool;

export const paymentTools = [
  paymentCreateTool,
  paymentRetrieveTool,
  paymentRetrieveByMerchantOrderIdTool,
  paymentRefundTool,
  paymentCancelOrRefundTool,
  paymentCancelOrRefundWithTransactionTool,
  paymentCancelTool,
  paymentAuthorizeTool,
  paymentCaptureAuthorizationTool,
] as const satisfies Tool[];
