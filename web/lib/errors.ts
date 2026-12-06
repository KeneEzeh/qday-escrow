import { BaseError, decodeErrorResult, UserRejectedRequestError } from "viem";
import { escrowAbi } from "./escrow-abi";

export function isUserRejection(error: unknown): boolean {
  if (error instanceof UserRejectedRequestError) {
    return true;
  }
  if (typeof error === "object" && error !== null && "name" in error) {
    return error.name === "UserRejectedRequestError";
  }
  return false;
}

function errorName(error: unknown): string | undefined {
  if (typeof error === "object" && error !== null && "name" in error) {
    const name = error.name;
    return typeof name === "string" ? name : undefined;
  }
  return undefined;
}

export function walletActionMessage(error: unknown, fallback: string): string {
  if (isUserRejection(error)) {
    return "Request rejected in the wallet.";
  }
  if (errorName(error) === "ProviderNotFoundError") {
    return "No injected wallet found. Install MetaMask or a similar wallet.";
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

const contractErrorMessages: Record<string, string> = {
  InvalidBuyer: "The contract rejected this buyer address.",
  SelfInvoice: "The contract rejected a self-invoice.",
  InvalidAmount: "The contract rejected this amount.",
  ResolverCannotBeParty: "The resolver cannot be a party to an invoice.",
  InvalidInvoice: "This invoice cannot be paid in its current status.",
  UnauthorizedPayer: "Only the invoice buyer can pay.",
  PaymentWindowClosed: "The payment window has closed.",
  PaymentWindowOpen: "The payment window is still open.",
  ConfirmWindowClosed: "The confirmation window has closed.",
  ConfirmWindowOpen: "The confirmation window is still open.",
  Unauthorized: "You are not allowed to raise a dispute on this invoice.",
  UnauthorizedResolver: "Only the on-chain resolver can resolve disputes.",
  SafeERC20FailedOperation: "The token transfer failed.",
};

export function decodeEscrowErrorName(error: unknown): string | undefined {
  const candidates: unknown[] = [error];
  if (error instanceof BaseError) {
    candidates.push(error.walk());
  }
  if (typeof error === "object" && error !== null) {
    const record = error as { cause?: unknown; data?: unknown };
    if (record.cause !== undefined) {
      candidates.push(record.cause);
    }
    if (typeof record.data === "string" && record.data.startsWith("0x")) {
      try {
        return decodeErrorResult({
          abi: escrowAbi,
          data: record.data as `0x${string}`,
        }).errorName;
      } catch {
        /* not an Escrow custom error */
      }
    }
  }
  for (const candidate of candidates) {
    if (typeof candidate !== "object" || candidate === null) {
      continue;
    }
    const record = candidate as { data?: unknown; cause?: { data?: unknown } };
    const data = record.data ?? record.cause?.data;
    if (typeof data === "string" && data.startsWith("0x")) {
      try {
        return decodeErrorResult({
          abi: escrowAbi,
          data: data as `0x${string}`,
        }).errorName;
      } catch {
        /* continue */
      }
    }
    if (typeof data === "object" && data !== null && "errorName" in data) {
      const name = (data as { errorName?: unknown }).errorName;
      if (typeof name === "string") {
        return name;
      }
    }
  }
  return undefined;
}

export function createInvoiceActionMessage(error: unknown): string {
  if (isUserRejection(error)) {
    return "Request rejected in the wallet.";
  }
  const name = errorName(error);
  if (name === "ChainMismatchError" || name === "ChainNotConfiguredError") {
    return "Wallet is not on QDay Aevum (chain ID 44005). Invoice creation was not sent.";
  }
  const decoded = decodeEscrowErrorName(error);
  if (decoded && contractErrorMessages[decoded]) {
    return contractErrorMessages[decoded];
  }
  if (decoded) {
    return `The contract reverted (${decoded}).`;
  }
  return walletActionMessage(error, "Could not create the invoice.");
}

export function payInvoiceActionMessage(error: unknown, stage: "approve" | "pay"): string {
  if (isUserRejection(error)) {
    return "Request rejected in the wallet.";
  }
  const name = errorName(error);
  if (name === "ChainMismatchError" || name === "ChainNotConfiguredError") {
    return stage === "approve"
      ? "Wallet is not on QDay Aevum (chain ID 44005). Approval was not sent."
      : "Wallet is not on QDay Aevum (chain ID 44005). Payment was not sent.";
  }
  const decoded = decodeEscrowErrorName(error);
  if (decoded && contractErrorMessages[decoded]) {
    return contractErrorMessages[decoded];
  }
  if (decoded) {
    return `The contract reverted (${decoded}).`;
  }
  return walletActionMessage(
    error,
    stage === "approve" ? "Could not approve the token." : "Could not pay the invoice.",
  );
}

export function lifecycleActionMessage(
  error: unknown,
  action:
    | "confirmDelivery"
    | "refundBySeller"
    | "claimRelease"
    | "raiseDispute"
    | "expireInvoice",
): string {
  if (isUserRejection(error)) {
    return "Request rejected in the wallet.";
  }
  const name = errorName(error);
  if (name === "ChainMismatchError" || name === "ChainNotConfiguredError") {
    return "Wallet is not on QDay Aevum (chain ID 44005). The transaction was not sent.";
  }
  const decoded = decodeEscrowErrorName(error);
  if (decoded === "UnauthorizedPayer") {
    if (action === "confirmDelivery") {
      return "Only the invoice buyer can confirm delivery.";
    }
    if (action === "refundBySeller" || action === "claimRelease") {
      return "Only the invoice seller can do this.";
    }
  }
  if (decoded === "InvalidInvoice") {
    return "This invoice cannot be used for this action in its current status.";
  }
  if (decoded && contractErrorMessages[decoded]) {
    return contractErrorMessages[decoded];
  }
  if (decoded) {
    return `The contract reverted (${decoded}).`;
  }
  return walletActionMessage(error, "The invoice action could not be completed.");
}

export function resolveDisputeActionMessage(error: unknown): string {
  if (isUserRejection(error)) {
    return "Request rejected in the wallet.";
  }
  const name = errorName(error);
  if (name === "ChainMismatchError" || name === "ChainNotConfiguredError") {
    return "Wallet is not on QDay Aevum (chain ID 44005). The transaction was not sent.";
  }
  const decoded = decodeEscrowErrorName(error);
  if (decoded === "InvalidInvoice") {
    return "This invoice is not Disputed and cannot be resolved.";
  }
  if (decoded && contractErrorMessages[decoded]) {
    return contractErrorMessages[decoded];
  }
  if (decoded) {
    return `The contract reverted (${decoded}).`;
  }
  return walletActionMessage(error, "The dispute could not be resolved.");
}
