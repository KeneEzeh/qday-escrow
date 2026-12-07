import { isAddressEqual, zeroAddress, type Address } from "viem";
import { EXPECTED_AEVUM_CHAIN_ID } from "./env";
import { paymentDeadline, windowTiming } from "./invoice-deadlines";
import type { InvoiceRecord } from "./invoice-record";
import { walletRole, type WalletRole } from "./invoice-role";
import { invoiceStatus } from "./invoice-status";

export type PayBlocker =
  | "escrow-missing"
  | "escrow-invalid"
  | "wallet-disconnected"
  | "wrong-chain"
  | "invoice-not-found"
  | "token-unavailable"
  | "not-buyer"
  | "already-paid"
  | "terminal-status"
  | "block-time-unavailable"
  | "payment-window-closed"
  | "insufficient-balance"
  | "funds-unavailable";

export type PayEvaluation = {
  blocker: PayBlocker | null;
  role: WalletRole;
  approvalRequired: boolean;
  canApprove: boolean;
  canPay: boolean;
};

export type PayPhaseKind =
  | "idle"
  | "approving-signature"
  | "approving-receipt"
  | "approved"
  | "paying-signature"
  | "paying-receipt"
  | "paid"
  | "unverified"
  | "unattributed"
  | "status-unavailable"
  | "error";

const UINT256_MAX = (BigInt(1) << BigInt(256)) - BigInt(1);

export function exactApprovalAmount(invoiceAmount: bigint): bigint {
  return invoiceAmount;
}

export function isUnlimitedApproval(value: bigint): boolean {
  return value === UINT256_MAX;
}

export function allowanceCovers(allowance: bigint, amount: bigint): boolean {
  return allowance >= amount;
}

export function approvalRequired(allowance: bigint, amount: bigint): boolean {
  return !allowanceCovers(allowance, amount);
}

export function payBlockerMessage(blocker: PayBlocker): string {
  switch (blocker) {
    case "escrow-missing":
      return "Escrow is not deployed. Payment is disabled until NEXT_PUBLIC_ESCROW_ADDRESS is set.";
    case "escrow-invalid":
      return "Escrow address is invalid and will not be used. Payment is disabled.";
    case "wallet-disconnected":
      return "Connect a wallet to pay this invoice.";
    case "wrong-chain":
      return `Switch to QDay Aevum (chain ID ${EXPECTED_AEVUM_CHAIN_ID}) before paying.`;
    case "invoice-not-found":
      return "Invoice not found.";
    case "token-unavailable":
      return "Escrow token configuration is unavailable. Payment is disabled.";
    case "not-buyer":
      return "Only the invoice buyer can pay.";
    case "already-paid":
      return "This invoice is already paid.";
    case "terminal-status":
      return "This invoice is no longer payable.";
    case "block-time-unavailable":
      return "Aevum block time is unavailable, so the payment deadline cannot be checked.";
    case "payment-window-closed":
      return "The payment deadline has passed (`timestamp >= createdAt + paymentWindow`).";
    case "insufficient-balance":
      return "Token balance is below the invoice amount.";
    case "funds-unavailable":
      return "Token balance and allowance have not loaded.";
  }
}

export function evaluatePay(input: {
  connected?: Address;
  chainId?: number;
  expectedChainId?: number;
  escrowStatus: "ok" | "missing" | "invalid";
  tokenAddress?: Address;
  invoice?: InvoiceRecord;
  resolver?: Address;
  paymentWindow?: bigint;
  timestamp?: bigint;
  balance?: bigint;
  allowance?: bigint;
}): PayEvaluation {
  const expectedChainId = input.expectedChainId ?? EXPECTED_AEVUM_CHAIN_ID;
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

  const approvalRequiredFlag =
    input.allowance !== undefined &&
    input.invoice !== undefined &&
    approvalRequired(input.allowance, input.invoice.amount);

  const blocked = (blocker: PayBlocker): PayEvaluation => ({
    blocker,
    role,
    approvalRequired: approvalRequiredFlag,
    canApprove: false,
    canPay: false,
  });

  if (input.escrowStatus === "missing") {
    return blocked("escrow-missing");
  }
  if (input.escrowStatus === "invalid") {
    return blocked("escrow-invalid");
  }
  if (input.connected === undefined) {
    return blocked("wallet-disconnected");
  }
  if (input.chainId !== expectedChainId) {
    return blocked("wrong-chain");
  }
  if (input.invoice === undefined || input.invoice.status === invoiceStatus.None) {
    return blocked("invoice-not-found");
  }
  if (
    input.tokenAddress === undefined ||
    isAddressEqual(input.tokenAddress, zeroAddress)
  ) {
    return blocked("token-unavailable");
  }
  if (role !== "buyer") {
    return blocked("not-buyer");
  }
  if (input.invoice.status === invoiceStatus.Paid) {
    return blocked("already-paid");
  }
  if (input.invoice.status !== invoiceStatus.Created) {
    return blocked("terminal-status");
  }
  if (input.paymentWindow === undefined || input.timestamp === undefined) {
    return blocked("block-time-unavailable");
  }
  const deadline = paymentDeadline(input.invoice.createdAt, input.paymentWindow);
  const timing = windowTiming(input.timestamp, deadline);
  if (timing.kind === "unavailable") {
    return blocked("block-time-unavailable");
  }
  if (timing.kind === "closed") {
    return blocked("payment-window-closed");
  }
  if (input.balance === undefined || input.allowance === undefined) {
    return blocked("funds-unavailable");
  }
  if (input.balance < input.invoice.amount) {
    return blocked("insufficient-balance");
  }

  return {
    blocker: null,
    role,
    approvalRequired: approvalRequiredFlag,
    canApprove: approvalRequiredFlag,
    canPay: !approvalRequiredFlag,
  };
}

export function verifyApprovalReceipt(input: {
  receiptStatus: "success" | "reverted";
  allowance: bigint;
  amount: bigint;
}):
  | { status: "ok" }
  | { status: "reverted" }
  | { status: "insufficient-allowance" } {
  if (input.receiptStatus !== "success") {
    return { status: "reverted" };
  }
  if (!allowanceCovers(input.allowance, input.amount)) {
    return { status: "insufficient-allowance" };
  }
  return { status: "ok" };
}

export function verifyPaymentReceipt(input: {
  receiptStatus: "success" | "reverted";
  invoiceStatus: number | undefined;
}): { status: "paid" } | { status: "reverted" } | { status: "unverified" } {
  if (input.receiptStatus !== "success") {
    return { status: "reverted" };
  }
  if (input.invoiceStatus !== invoiceStatus.Paid) {
    return { status: "unverified" };
  }
  return { status: "paid" };
}

export function isPayBusy(phase: PayPhaseKind): boolean {
  return (
    phase === "approving-signature" ||
    phase === "approving-receipt" ||
    phase === "paying-signature" ||
    phase === "paying-receipt"
  );
}

export function acquireSubmissionLock(inFlight: { current: boolean }): boolean {
  if (inFlight.current) {
    return false;
  }
  inFlight.current = true;
  return true;
}

export function releaseSubmissionLock(inFlight: { current: boolean }): void {
  inFlight.current = false;
}
