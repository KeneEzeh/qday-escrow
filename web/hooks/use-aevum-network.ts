"use client";

import { useCallback, useState } from "react";
import { useAccount, useSwitchChain } from "wagmi";
import { aevum } from "@/lib/chain";
import { walletActionMessage } from "@/lib/errors";

export function useAevumNetwork() {
  const { isConnected, chainId } = useAccount();
  const { switchChainAsync, isPending } = useSwitchChain();
  const [error, setError] = useState<string | null>(null);

  const isAevum = isConnected && chainId === aevum.id;
  const isWrongNetwork =
    isConnected && chainId !== undefined && chainId !== aevum.id;

  const switchToAevum = useCallback(async () => {
    setError(null);
    try {
      await switchChainAsync({ chainId: aevum.id });
    } catch (caught) {
      setError(walletActionMessage(caught, "Could not switch network."));
    }
  }, [switchChainAsync]);

  return {
    chainId: isConnected ? chainId : undefined,
    isAevum,
    isWrongNetwork,
    isSwitching: isPending,
    error,
    switchToAevum,
  };
}
