import { isAddressEqual, type Address } from "viem";
import { acquireSubmissionLock, releaseSubmissionLock } from "./pay-invoice";

export type WriteIdentity = {
  account?: Address;
  chainId?: number;
};

export type WriteSession = {
  generation: number;
  inFlight: { current: boolean };
  identity: WriteIdentity;
};

export type BeginWriteResult =
  | { ok: true; generation: number }
  | { ok: false; generation: number; identityChanged: boolean };

export function createWriteSession(identity: WriteIdentity = {}): WriteSession {
  return { generation: 0, inFlight: { current: false }, identity: { ...identity } };
}

export function writeIdentityEquals(a: WriteIdentity, b: WriteIdentity): boolean {
  const left = a.account;
  const right = b.account;
  const accountSame =
    left === undefined || right === undefined
      ? left === right
      : left.toLowerCase() === right.toLowerCase();
  return accountSame && a.chainId === b.chainId;
}

/** Bumps generation when the bound account or chain differs. No-op when unchanged. */
export function syncWriteIdentity(session: WriteSession, identity: WriteIdentity): boolean {
  if (writeIdentityEquals(session.identity, identity)) {
    return false;
  }
  session.generation += 1;
  session.identity = { account: identity.account, chainId: identity.chainId };
  return true;
}

/** Call when the connected account or chain changes so in-flight UI cannot apply to the new identity. */
export function bumpWriteGeneration(session: WriteSession): number {
  session.generation += 1;
  return session.generation;
}

/**
 * Starts a write for `identity`. If that identity differs from the session,
 * generation is bumped synchronously before the lock is taken so a new
 * account cannot inherit the previous write's generation.
 */
export function beginWrite(
  session: WriteSession,
  identity: WriteIdentity = {},
): BeginWriteResult {
  const identityChanged = syncWriteIdentity(session, identity);
  if (!acquireSubmissionLock(session.inFlight)) {
    return { ok: false, generation: session.generation, identityChanged };
  }
  return { ok: true, generation: session.generation };
}

export function finishWrite(session: WriteSession): void {
  releaseSubmissionLock(session.inFlight);
}

export function isCurrentWrite(session: WriteSession, generation: number): boolean {
  return session.generation === generation;
}

/** Duplicate-submit UI must not attach to a different identity. */
export function shouldShowDuplicateSubmit(result: BeginWriteResult): boolean {
  return !result.ok && !result.identityChanged;
}

export function receiptSenderMatches(
  from: Address | undefined,
  expected: Address,
): boolean {
  if (from === undefined) {
    return false;
  }
  return isAddressEqual(from, expected);
}

export function senderMismatchMessage(from: Address | undefined): string {
  if (from === undefined) {
    return "The transaction was confirmed on-chain, but its sender could not be verified. It is not attributed to the connected wallet.";
  }
  return "The transaction was confirmed on-chain, but it was sent by a different account than this session captured. It is not attributed to the connected wallet.";
}

/** Account-scoped discovery key prefix. Does not match other wallets. */
export function discoveryInvalidationKey(escrow: Address, wallet: Address) {
  return ["invoice-discovery", escrow, wallet] as const;
}

export function shouldInvalidateDiscovery(input: {
  receiptStatus: "success" | "reverted";
  senderMatched: boolean;
}): boolean {
  return input.receiptStatus === "success" && input.senderMatched;
}
