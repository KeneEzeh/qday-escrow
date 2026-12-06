export type TokenAmountParse =
  | { status: "ok"; amount: bigint; decimals: number }
  | { status: "invalid"; reason: TokenAmountReason };

export type TokenAmountReason =
  | "empty"
  | "malformed"
  | "negative"
  | "zero"
  | "excessive-precision"
  | "overflow"
  | "decimals-unavailable";

function pow10(decimals: number): bigint {
  let value = BigInt(1);
  const ten = BigInt(10);
  for (let i = 0; i < decimals; i += 1) {
    value = value * ten;
  }
  return value;
}

const UINT256_MAX = (BigInt(1) << BigInt(256)) - BigInt(1);

/** Parse a decimal token amount into base units without floating-point math. */
export function parseTokenAmount(
  raw: string,
  decimals: number | undefined,
): TokenAmountParse {
  if (decimals === undefined || !Number.isInteger(decimals) || decimals < 0) {
    return { status: "invalid", reason: "decimals-unavailable" };
  }

  const trimmed = raw.trim();
  if (trimmed === "") {
    return { status: "invalid", reason: "empty" };
  }
  if (trimmed.startsWith("-")) {
    return { status: "invalid", reason: "negative" };
  }
  if (!/^(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(trimmed)) {
    return { status: "invalid", reason: "malformed" };
  }

  const [whole, fraction = ""] = trimmed.split(".");
  if (fraction.length > decimals) {
    return { status: "invalid", reason: "excessive-precision" };
  }

  const paddedFraction = fraction.padEnd(decimals, "0");
  try {
    const amount = BigInt(whole) * pow10(decimals) + BigInt(paddedFraction || "0");
    if (amount === BigInt(0)) {
      return { status: "invalid", reason: "zero" };
    }
    if (amount > UINT256_MAX) {
      return { status: "invalid", reason: "overflow" };
    }
    return { status: "ok", amount, decimals };
  } catch {
    return { status: "invalid", reason: "malformed" };
  }
}

export function tokenAmountMessage(reason: TokenAmountReason, decimals: number | undefined): string {
  switch (reason) {
    case "empty":
      return "Enter an amount.";
    case "negative":
      return "Amount cannot be negative.";
    case "zero":
      return "Amount must be greater than zero.";
    case "excessive-precision":
      return decimals === undefined
        ? "Amount has too many decimal places."
        : `Amount can have at most ${decimals} decimal places.`;
    case "overflow":
      return "Amount is larger than the token allows.";
    case "decimals-unavailable":
      return "Token decimals are unavailable, so the amount cannot be converted.";
    case "malformed":
    default:
      return "Enter a valid decimal amount (no commas or scientific notation).";
  }
}

/** Exported for tests that assert conversion uses integer scaling. */
export function scaleTokenUnits(whole: bigint, fractionDigits: string, decimals: number): bigint {
  return whole * pow10(decimals) + BigInt(fractionDigits.padEnd(decimals, "0") || "0");
}
