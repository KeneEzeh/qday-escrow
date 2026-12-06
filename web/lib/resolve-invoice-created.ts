import {
  isAddressEqual,
  parseEventLogs,
  type Address,
  type Hash,
  type Log,
} from "viem";
import { escrowAbi } from "./escrow-abi";

export type InvoiceCreatedMatch = {
  invoiceId: bigint;
  seller: Address;
  buyer: Address;
  amount: bigint;
};

export type CreatedInvoiceMatchResult =
  | { status: "unique"; match: InvoiceCreatedMatch }
  | { status: "ambiguous"; invoiceIds: bigint[] }
  | { status: "none" };

export type ResolveCreatedResult =
  | { status: "ok"; invoiceId: bigint; source: "event"; hash: Hash }
  | { status: "reverted"; hash: Hash }
  | { status: "unverified"; hash: Hash; reason: "missing-event" | "ambiguous" };

export function parseInvoiceCreatedLogs(
  logs: readonly Log[],
  escrow: Address,
): InvoiceCreatedMatch[] {
  const parsed = parseEventLogs({
    abi: escrowAbi,
    eventName: "InvoiceCreated",
    logs: [...logs],
  });
  const matches: InvoiceCreatedMatch[] = [];
  for (const event of parsed) {
    if (!isAddressEqual(event.address, escrow)) {
      continue;
    }
    const { invoiceId, seller, buyer, amount } = event.args;
    if (
      invoiceId === undefined ||
      seller === undefined ||
      buyer === undefined ||
      amount === undefined
    ) {
      continue;
    }
    matches.push({ invoiceId, seller, buyer, amount });
  }
  return matches;
}

export function matchCreatedInvoice(
  events: InvoiceCreatedMatch[],
  expected: { seller: Address; buyer: Address; amount: bigint },
): CreatedInvoiceMatchResult {
  const matched = events.filter(
    (event) =>
      isAddressEqual(event.seller, expected.seller) &&
      isAddressEqual(event.buyer, expected.buyer) &&
      event.amount === expected.amount,
  );
  if (matched.length === 0) {
    return { status: "none" };
  }
  const invoiceIds = [...new Set(matched.map((event) => event.invoiceId.toString()))].map(
    (id) => BigInt(id),
  );
  if (invoiceIds.length !== 1 || matched[0] === undefined) {
    return { status: "ambiguous", invoiceIds };
  }
  return { status: "unique", match: matched[0] };
}

export function resolveCreatedInvoiceId(input: {
  receiptStatus: "success" | "reverted";
  hash: Hash;
  logs: readonly Log[];
  escrow: Address;
  seller: Address;
  buyer: Address;
  amount: bigint;
}): ResolveCreatedResult {
  if (input.receiptStatus !== "success") {
    return { status: "reverted", hash: input.hash };
  }

  const events = parseInvoiceCreatedLogs(input.logs, input.escrow);
  const matched = matchCreatedInvoice(events, {
    seller: input.seller,
    buyer: input.buyer,
    amount: input.amount,
  });
  if (matched.status === "unique") {
    return {
      status: "ok",
      invoiceId: matched.match.invoiceId,
      source: "event",
      hash: input.hash,
    };
  }
  if (matched.status === "ambiguous") {
    return { status: "unverified", hash: input.hash, reason: "ambiguous" };
  }
  return { status: "unverified", hash: input.hash, reason: "missing-event" };
}

export function unverifiedInvoiceMessage(reason: "missing-event" | "ambiguous"): string {
  if (reason === "ambiguous") {
    return "The transaction was confirmed, but multiple InvoiceCreated events matched, so the invoice ID could not be verified.";
  }
  return "The transaction was confirmed, but InvoiceCreated was not found in the receipt, so the invoice ID could not be verified.";
}
