export type InvoiceIdParse =
  | { status: "ok"; id: bigint }
  | { status: "invalid"; raw: string };

/** Positive decimal integers only. Rejects 0, signs, decimals, hex, and scientific notation. */
export function parseInvoiceId(raw: string): InvoiceIdParse {
  const trimmed = raw.trim();
  if (!/^[1-9][0-9]*$/.test(trimmed)) {
    return { status: "invalid", raw };
  }
  try {
    return { status: "ok", id: BigInt(trimmed) };
  } catch {
    return { status: "invalid", raw };
  }
}
