import { isAddressEqual, type Address } from "viem";
import { EXPECTED_AEVUM_CHAIN_ID } from "./env";
import type { InvoiceRecord } from "./invoice-record";
import { invoiceStatus } from "./invoice-status";

export type ResolveOutcome = "release-to-seller" | "refund-buyer";

export type ResolverBlocker =
  | "escrow-missing"
  | "escrow-invalid"
  | "wallet-disconnected"
  | "wrong-chain"
  | "resolver-unavailable"
  | "not-resolver";

export type ResolveBlocker =
  | ResolverBlocker
  | "invoice-not-found"
  | "not-disputed";

export type ResolvePhaseKind =
  | "idle"
  | "awaiting-signature"
  | "pending-receipt"
  | "success"
  | "unverified"
  | "unattributed"
  | "status-unavailable"
  | "error";

export function releaseToSellerArg(outcome: ResolveOutcome): boolean {
  return outcome === "release-to-seller";
}

export function expectedStatusAfterResolve(outcome: ResolveOutcome): number {
  return outcome === "release-to-seller"
    ? invoiceStatus.Released
    : invoiceStatus.Refunded;
}

export function resolveOutcomeLabel(outcome: ResolveOutcome): string {
  return outcome === "release-to-seller"
    ? "Release funds to seller"
    : "Refund buyer";
}

export function resolverBlockerMessage(blocker: ResolverBlocker): string {
  switch (blocker) {
    case "escrow-missing":
      return "Escrow is not deployed. Resolver actions are disabled.";
    case "escrow-invalid":
      return "Escrow address is invalid and will not be used.";
    case "wallet-disconnected":
      return "Connect the resolver wallet to resolve disputes.";
    case "wrong-chain":
      return `Switch to QDay Aevum (chain ID ${EXPECTED_AEVUM_CHAIN_ID}) before resolving.`;
    case "resolver-unavailable":
      return "On-chain resolver() has not loaded. Authorization cannot be proven.";
    case "not-resolver":
      return "Only the on-chain resolver can resolve disputes.";
  }
}

export function resolveBlockerMessage(blocker: ResolveBlocker): string {
  if (blocker === "invoice-not-found") {
    return "Invoice not found.";
  }
  if (blocker === "not-disputed") {
    return "Only invoices in Disputed status can be resolved.";
  }
  return resolverBlockerMessage(blocker);
}

/** Authorization uses the on-chain resolver() value, never an env override. */
export function evaluateResolverAuthorization(input: {
  connected?: Address;
  chainId?: number;
  expectedChainId?: number;
  escrowStatus: "ok" | "missing" | "invalid";
  onChainResolver?: Address;
}): { ok: true } | { ok: false; blocker: ResolverBlocker } {
  if (input.escrowStatus === "missing") {
    return { ok: false, blocker: "escrow-missing" };
  }
  if (input.escrowStatus === "invalid") {
    return { ok: false, blocker: "escrow-invalid" };
  }
  if (input.connected === undefined) {
    return { ok: false, blocker: "wallet-disconnected" };
  }
  if (input.chainId !== (input.expectedChainId ?? EXPECTED_AEVUM_CHAIN_ID)) {
    return { ok: false, blocker: "wrong-chain" };
  }
  if (input.onChainResolver === undefined) {
    return { ok: false, blocker: "resolver-unavailable" };
  }
  if (!isAddressEqual(input.connected, input.onChainResolver)) {
    return { ok: false, blocker: "not-resolver" };
  }
  return { ok: true };
}

export function evaluateResolveDispute(input: {
  connected?: Address;
  chainId?: number;
  expectedChainId?: number;
  escrowStatus: "ok" | "missing" | "invalid";
  onChainResolver?: Address;
  invoice?: InvoiceRecord;
}): { ok: true; outcomeStatuses: { release: number; refund: number } } | { ok: false; blocker: ResolveBlocker } {
  const auth = evaluateResolverAuthorization(input);
  if (!auth.ok) {
    return auth;
  }
  if (input.invoice === undefined || input.invoice.status === invoiceStatus.None) {
    return { ok: false, blocker: "invoice-not-found" };
  }
  if (input.invoice.status !== invoiceStatus.Disputed) {
    return { ok: false, blocker: "not-disputed" };
  }
  return {
    ok: true,
    outcomeStatuses: {
      release: invoiceStatus.Released,
      refund: invoiceStatus.Refunded,
    },
  };
}

export function filterDisputedInvoices<T extends { record: { status: number } }>(
  invoices: readonly T[],
): T[] {
  return invoices.filter((item) => item.record.status === invoiceStatus.Disputed);
}

export function verifyResolveReceipt(input: {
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

export function isResolveBusy(phase: ResolvePhaseKind): boolean {
  return phase === "awaiting-signature" || phase === "pending-receipt";
}
