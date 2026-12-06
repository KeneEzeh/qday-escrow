"use client";

import { useCallback, useState } from "react";
import { useAccount, useConnect, useDisconnect } from "wagmi";
import { walletActionMessage } from "@/lib/errors";

export function useWalletConnection() {
  const { address, isConnected, isConnecting, status } = useAccount();
  const { connectAsync, connectors, isPending: isConnectPending } =
    useConnect();
  const { disconnect, isPending: isDisconnectPending } = useDisconnect();
  const [error, setError] = useState<string | null>(null);

  const injectedConnector = connectors.find(
    (connector) => connector.id === "injected" || connector.type === "injected",
  );

  const connect = useCallback(async () => {
    setError(null);
    if (!injectedConnector) {
      setError("No injected wallet found. Install MetaMask or a similar wallet.");
      return;
    }
    try {
      await connectAsync({ connector: injectedConnector });
    } catch (caught) {
      setError(walletActionMessage(caught, "Could not connect wallet."));
    }
  }, [connectAsync, injectedConnector]);

  const disconnectWallet = useCallback(() => {
    setError(null);
    disconnect();
  }, [disconnect]);

  return {
    address,
    isConnected,
    isConnecting: isConnecting || isConnectPending,
    isDisconnecting: isDisconnectPending,
    status,
    error,
    hasInjectedWallet: Boolean(injectedConnector),
    connect,
    disconnect: disconnectWallet,
  };
}
