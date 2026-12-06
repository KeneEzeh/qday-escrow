import {
  getAddress,
  isAddress,
  isAddressEqual,
  zeroAddress,
  type Address,
} from "viem";
import { EXPECTED_AEVUM_CHAIN_ID } from "./env";
import {
  parseTokenAmount,
  tokenAmountMessage,
  type TokenAmountParse,
} from "./parse-token-amount";

export type BuyerValidation =
  | { status: "ok"; address: Address }
  | { status: "invalid"; reason: BuyerReason };

export type BuyerReason =
  | "empty"
  | "malformed"
  | "zero"
  | "self"
  | "resolver";

export function validateBuyerAddress(
  raw: string,
  seller: Address | undefined,
  resolver?: Address,
): BuyerValidation {
  const trimmed = raw.trim();
  if (trimmed === "") {
    return { status: "invalid", reason: "empty" };
  }
  if (!isAddress(trimmed, { strict: false })) {
    return { status: "invalid", reason: "malformed" };
  }
  const address = getAddress(trimmed);
  if (isAddressEqual(address, zeroAddress)) {
    return { status: "invalid", reason: "zero" };
  }
  if (seller !== undefined && isAddressEqual(address, seller)) {
    return { status: "invalid", reason: "self" };
  }
  if (resolver !== undefined && isAddressEqual(address, resolver)) {
    return { status: "invalid", reason: "resolver" };
  }
  return { status: "ok", address };
}

export function buyerMessage(reason: BuyerReason): string {
  switch (reason) {
    case "empty":
      return "Enter a buyer address.";
    case "malformed":
      return "Buyer must be a valid Ethereum address.";
    case "zero":
      return "Buyer cannot be the zero address.";
    case "self":
      return "Buyer cannot be your own address.";
    case "resolver":
      return "The resolver cannot be a party to an invoice.";
  }
}

export type CreateInvoiceBlocker =
  | "wallet-disconnected"
  | "wrong-chain"
  | "escrow-missing"
  | "escrow-invalid"
  | "token-decimals-unavailable"
  | "seller-is-resolver";

export function createInvoiceBlocker(input: {
  seller?: Address;
  chainId?: number;
  expectedChainId?: number;
  escrowStatus: "ok" | "missing" | "invalid";
  decimals?: number;
  resolver?: Address;
}): CreateInvoiceBlocker | null {
  if (input.seller === undefined) {
    return "wallet-disconnected";
  }
  const expected = input.expectedChainId ?? EXPECTED_AEVUM_CHAIN_ID;
  if (input.chainId !== expected) {
    return "wrong-chain";
  }
  if (input.escrowStatus === "missing") {
    return "escrow-missing";
  }
  if (input.escrowStatus === "invalid") {
    return "escrow-invalid";
  }
  if (input.decimals === undefined) {
    return "token-decimals-unavailable";
  }
  if (
    input.resolver !== undefined &&
    isAddressEqual(input.seller, input.resolver)
  ) {
    return "seller-is-resolver";
  }
  return null;
}

export function createInvoiceBlockerMessage(blocker: CreateInvoiceBlocker): string {
  switch (blocker) {
    case "wallet-disconnected":
      return "Connect a wallet to create an invoice.";
    case "wrong-chain":
      return `Switch to QDay Aevum (chain ID ${EXPECTED_AEVUM_CHAIN_ID}) before creating an invoice.`;
    case "escrow-missing":
      return "Escrow is not deployed. Invoice creation is disabled until NEXT_PUBLIC_ESCROW_ADDRESS is set.";
    case "escrow-invalid":
      return "Escrow address is invalid and will not be used. Invoice creation is disabled.";
    case "token-decimals-unavailable":
      return "Token decimals have not loaded, so amounts cannot be converted safely.";
    case "seller-is-resolver":
      return "The resolver cannot create invoices.";
  }
}

export function parseCreateInvoiceFields(input: {
  buyerRaw: string;
  amountRaw: string;
  seller?: Address;
  resolver?: Address;
  decimals?: number;
}): {
  buyer: BuyerValidation;
  amount: TokenAmountParse;
  ready: boolean;
  messages: { buyer?: string; amount?: string };
} {
  const buyer = validateBuyerAddress(input.buyerRaw, input.seller, input.resolver);
  const amount = parseTokenAmount(input.amountRaw, input.decimals);
  const messages: { buyer?: string; amount?: string } = {};
  if (buyer.status === "invalid") {
    messages.buyer = buyerMessage(buyer.reason);
  }
  if (amount.status === "invalid") {
    messages.amount = tokenAmountMessage(amount.reason, input.decimals);
  }
  return {
    buyer,
    amount,
    ready: buyer.status === "ok" && amount.status === "ok",
    messages,
  };
}
