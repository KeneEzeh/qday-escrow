import type { Address } from "viem";
import { networkDefaults } from "@/lib/env";

export function shortAddress(address: Address): string {
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function explorerAddressUrl(address: Address): string {
  return `${networkDefaults.explorer}/address/${address}`;
}

export function explorerTxUrl(hash: `0x${string}`): string {
  return `${networkDefaults.explorer}/tx/${hash}`;
}

export function parseTxHash(raw: string | null | undefined): `0x${string}` | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  const trimmed = raw.trim();
  if (!/^0x[0-9a-fA-F]{64}$/.test(trimmed)) {
    return undefined;
  }
  return trimmed as `0x${string}`;
}

export function formatUnixSeconds(seconds: bigint): string {
  if (seconds <= BigInt(0)) {
    return "—";
  }
  const millis = Number(seconds * BigInt(1000));
  if (!Number.isSafeInteger(millis)) {
    return `${seconds.toString()} (unix)`;
  }
  return new Date(millis).toISOString().replace(".000Z", "Z");
}

export function formatTokenAmount(amount: bigint, decimals: number | undefined): string {
  if (decimals === undefined) {
    return `${amount.toString()} (base units)`;
  }
  const negative = amount < BigInt(0);
  const value = negative ? -amount : amount;
  const digits = value.toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, digits.length - decimals) || "0";
  const fraction = digits.slice(digits.length - decimals);
  const trimmedFraction = fraction.replace(/0+$/, "");
  const formatted = trimmedFraction.length > 0 ? `${whole}.${trimmedFraction}` : whole;
  return negative ? `-${formatted}` : formatted;
}

export function formatWindowSeconds(seconds: bigint): string {
  const asNumber = Number(seconds);
  if (!Number.isSafeInteger(asNumber)) {
    return `${seconds.toString()} seconds`;
  }
  const days = asNumber / 86_400;
  if (asNumber % 86_400 === 0) {
    const label = days === 1 ? "day" : "days";
    return `${asNumber.toLocaleString()} seconds (${days} ${label})`;
  }
  const hours = asNumber / 3_600;
  if (asNumber % 3_600 === 0) {
    const label = hours === 1 ? "hour" : "hours";
    return `${asNumber.toLocaleString()} seconds (${hours} ${label})`;
  }
  return `${asNumber.toLocaleString()} seconds`;
}
