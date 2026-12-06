import type { Address } from "viem";

export type InvoiceRecord = {
  seller: Address;
  buyer: Address;
  amount: bigint;
  status: number;
  createdAt: bigint;
  paidAt: bigint;
};

export function normalizeInvoice(data: unknown): InvoiceRecord | undefined {
  if (data === undefined || data === null) {
    return undefined;
  }
  if (Array.isArray(data) && data.length >= 6) {
    return {
      seller: data[0] as Address,
      buyer: data[1] as Address,
      amount: data[2] as bigint,
      status: Number(data[3]),
      createdAt: data[4] as bigint,
      paidAt: data[5] as bigint,
    };
  }
  if (typeof data === "object") {
    const row = data as {
      seller: Address;
      buyer: Address;
      amount: bigint;
      status: number | bigint;
      createdAt: bigint;
      paidAt: bigint;
    };
    if (
      row.seller === undefined ||
      row.buyer === undefined ||
      row.amount === undefined ||
      row.status === undefined
    ) {
      return undefined;
    }
    return {
      seller: row.seller,
      buyer: row.buyer,
      amount: row.amount,
      status: Number(row.status),
      createdAt: row.createdAt,
      paidAt: row.paidAt,
    };
  }
  return undefined;
}
