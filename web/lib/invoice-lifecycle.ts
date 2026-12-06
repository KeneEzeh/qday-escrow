import { EXPECTED_AEVUM_CHAIN_ID } from "./env";
import { confirmDeadline, paymentDeadline, windowTiming } from "./invoice-deadlines";
import type { InvoiceRecord } from "./invoice-record";
import { walletRole, type WalletRole } from "./invoice-role";
import { describeInvoiceStatus, invoiceStatus } from "./invoice-status";
import type { Address } from "viem";

export type LifecycleAction =
  | "confirmDelivery"
  | "refundBySeller"
  | "claimRelease"
  | "raiseDispute"
  | "expireInvoice";

export type LifecycleBlocker =
  | "escrow-missing"
  | "escrow-invalid"
  | "wallet-disconnected"
  | "wrong-chain"
  | "invoice-not-found"
  | "wrong-status"
  | "not-buyer"
  | "not-seller"
  | "not-party"
  | "block-time-unavailable"
  | "confirm-window-closed"
  | "confirm-window-open"
  | "payment-window-open";

export type LifecyclePhaseKind =
  | "idle"
  | "awaiting-signature"
  | "pending-receipt"
  | "success"
  | "unverified"
  | "unattributed"
  | "status-unavailable"
  | "error";

export const lifecycleActions: readonly LifecycleAction[] = [
  "confirmDelivery",
  "refundBySeller",
  "claimRelease",
  "raiseDispute",
  "expireInvoice",
] as const;

export const expectedStatusAfter: Record<LifecycleAction, number> = {
  confirmDelivery: invoiceStatus.Released,
  refundBySeller: invoiceStatus.Refunded,
  claimRelease: invoiceStatus.Released,
  raiseDispute: invoiceStatus.Disputed,
  expireInvoice: invoiceStatus.Expired,
};

export function lifecycleActionLabel(action: LifecycleAction): string {
  switch (action) {
    case "confirmDelivery":
      return "Confirm delivery";
    case "refundBySeller":
      return "Refund buyer";
    case "claimRelease":
      return "Claim release";
    case "raiseDispute":
      return "Raise dispute";
    case "expireInvoice":
      return "Expire invoice";
  }
}

export function lifecycleActionConsequence(action: LifecycleAction): string {
  switch (action) {
    case "confirmDelivery":
      return "Releases escrowed tokens to the seller. The invoice becomes Released. This cannot be undone in the app.";
    case "refundBySeller":
      return "Returns escrowed tokens to the buyer. The invoice becomes Refunded. This cannot be undone in the app.";
    case "claimRelease":
      return "Releases escrowed tokens to the seller. Timeout is not proof of delivery. The invoice becomes Released.";
    case "raiseDispute":
      return "Marks the invoice Disputed. Only the designated on-chain resolver can then pay out.";
    case "expireInvoice":
      return "Marks this unpaid invoice Expired. It can no longer be paid.";
  }
}

export function lifecycleBlockerMessage(blocker: LifecycleBlocker): string {
  switch (blocker) {
    case "escrow-missing":
      return "Escrow is not deployed. Actions are disabled until NEXT_PUBLIC_ESCROW_ADDRESS is set.";
    case "escrow-invalid":
      return "Escrow address is invalid and will not be used.";
    case "wallet-disconnected":
      return "Connect a wallet to use invoice actions.";
    case "wrong-chain":
      return `Switch to QDay Aevum (chain ID ${EXPECTED_AEVUM_CHAIN_ID}) before submitting.`;
    case "invoice-not-found":
      return "Invoice not found.";
    case "wrong-status":
      return "This invoice is not in a status that allows this action.";
    case "not-buyer":
      return "Only the invoice buyer can confirm delivery.";
    case "not-seller":
      return "Only the invoice seller can do this.";
    case "not-party":
      return "Only the buyer or seller can raise a dispute.";
    case "block-time-unavailable":
      return "Aevum block time is unavailable, so the deadline cannot be checked.";
    case "confirm-window-closed":
      return "The confirmation window has closed (`timestamp >= paidAt + confirmWindow`).";
    case "confirm-window-open":
      return "The confirmation window is still open (`timestamp < paidAt + confirmWindow`).";
    case "payment-window-open":
      return "The payment window is still open (`timestamp < createdAt + paymentWindow`).";
  }
}

export type LifecycleInput = {
  connected?: Address;
  chainId?: number;
  expectedChainId?: number;
  escrowStatus: "ok" | "missing" | "invalid";
  invoice?: InvoiceRecord;
  resolver?: Address;
  paymentWindow?: bigint;
  confirmWindow?: bigint;
  timestamp?: bigint;
};

function commonBlocker(input: LifecycleInput): LifecycleBlocker | null {
  if (input.escrowStatus === "missing") {
    return "escrow-missing";
  }
  if (input.escrowStatus === "invalid") {
    return "escrow-invalid";
  }
  if (input.connected === undefined) {
    return "wallet-disconnected";
  }
  if (input.chainId !== (input.expectedChainId ?? EXPECTED_AEVUM_CHAIN_ID)) {
    return "wrong-chain";
  }
  if (input.invoice === undefined || input.invoice.status === invoiceStatus.None) {
    return "invoice-not-found";
  }
  return null;
}

export function evaluateLifecycleAction(
  action: LifecycleAction,
  input: LifecycleInput,
): { ok: true; role: WalletRole } | { ok: false; blocker: LifecycleBlocker; role: WalletRole } {
  const role = input.invoice
    ? walletRole({
        connected: input.connected,
        seller: input.invoice.seller,
        buyer: input.invoice.buyer,
        resolver: input.resolver,
      })
    : input.connected
      ? "unrelated"
      : "disconnected";

  const common = commonBlocker(input);
  if (common) {
    return { ok: false, blocker: common, role };
  }
  const invoice = input.invoice as InvoiceRecord;
  if (!describeInvoiceStatus(invoice.status).known) {
    return { ok: false, blocker: "wrong-status", role };
  }

  if (action === "expireInvoice") {
    if (invoice.status !== invoiceStatus.Created) {
      return { ok: false, blocker: "wrong-status", role };
    }
    if (input.paymentWindow === undefined || input.timestamp === undefined) {
      return { ok: false, blocker: "block-time-unavailable", role };
    }
    const timing = windowTiming(
      input.timestamp,
      paymentDeadline(invoice.createdAt, input.paymentWindow),
    );
    if (timing.kind === "unavailable") {
      return { ok: false, blocker: "block-time-unavailable", role };
    }
    if (timing.kind === "open") {
      return { ok: false, blocker: "payment-window-open", role };
    }
    return { ok: true, role };
  }

  if (invoice.status !== invoiceStatus.Paid) {
    return { ok: false, blocker: "wrong-status", role };
  }

  if (action === "confirmDelivery") {
    if (role !== "buyer") {
      return { ok: false, blocker: "not-buyer", role };
    }
    return { ok: true, role };
  }

  if (input.confirmWindow === undefined || input.timestamp === undefined) {
    return { ok: false, blocker: "block-time-unavailable", role };
  }
  const confirmTiming = windowTiming(
    input.timestamp,
    confirmDeadline(invoice.paidAt, input.confirmWindow),
  );
  if (confirmTiming.kind === "unavailable") {
    return { ok: false, blocker: "block-time-unavailable", role };
  }

  if (action === "refundBySeller") {
    if (role !== "seller") {
      return { ok: false, blocker: "not-seller", role };
    }
    if (confirmTiming.kind === "closed") {
      return { ok: false, blocker: "confirm-window-closed", role };
    }
    return { ok: true, role };
  }

  if (action === "claimRelease") {
    if (role !== "seller") {
      return { ok: false, blocker: "not-seller", role };
    }
    if (confirmTiming.kind === "open") {
      return { ok: false, blocker: "confirm-window-open", role };
    }
    return { ok: true, role };
  }

  if (action === "raiseDispute") {
    if (role !== "buyer" && role !== "seller") {
      return { ok: false, blocker: "not-party", role };
    }
    if (confirmTiming.kind === "closed") {
      return { ok: false, blocker: "confirm-window-closed", role };
    }
    return { ok: true, role };
  }

  return { ok: false, blocker: "wrong-status", role };
}

export function availableLifecycleActions(input: LifecycleInput): LifecycleAction[] {
  return lifecycleActions.filter((action) => evaluateLifecycleAction(action, input).ok);
}

export function verifyLifecycleReceipt(input: {
  receiptStatus: "success" | "reverted";
  expectedStatus: number;
  readStatus?: number;
  readFailed?: boolean;
}):
  | { status: "ok" }
  | { status: "reverted" }
  | { status: "unverified" }
  | { status: "status-unavailable" } {
  if (input.receiptStatus !== "success") {
    return { status: "reverted" };
  }
  if (input.readFailed) {
    return { status: "status-unavailable" };
  }
  if (input.readStatus !== input.expectedStatus) {
    return { status: "unverified" };
  }
  return { status: "ok" };
}

export function isLifecycleBusy(phase: LifecyclePhaseKind): boolean {
  return phase === "awaiting-signature" || phase === "pending-receipt";
}
