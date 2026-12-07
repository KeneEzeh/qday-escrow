"use client";

import { useEffect, useRef } from "react";
import type { Address } from "viem";
import {
  createWriteSession,
  syncWriteIdentity,
  type WriteSession,
} from "@/lib/write-session";

/** Bumps write-generation when the wallet account or chain changes. */
export function useWriteSession(
  account: Address | undefined,
  chainId: number | undefined,
  onIdentityChange: () => void,
): WriteSession {
  const sessionRef = useRef<WriteSession | null>(null);
  if (sessionRef.current === null) {
    sessionRef.current = createWriteSession({ account, chainId });
  }
  const onChangeRef = useRef(onIdentityChange);
  onChangeRef.current = onIdentityChange;

  useEffect(() => {
    const changed = syncWriteIdentity(sessionRef.current!, { account, chainId });
    if (!changed) {
      return;
    }
    onChangeRef.current();
  }, [account, chainId]);

  return sessionRef.current;
}
