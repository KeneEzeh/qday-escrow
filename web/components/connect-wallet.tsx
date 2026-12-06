"use client";

import { useWalletConnection } from "@/hooks/use-wallet-connection";
import { shortAddress } from "@/lib/format";

export function ConnectWallet() {
  const {
    address,
    isConnected,
    isConnecting,
    isDisconnecting,
    error,
    hasInjectedWallet,
    connect,
    disconnect,
  } = useWalletConnection();

  if (isConnected && address) {
    return (
      <div className="flex flex-col items-end gap-2">
        <div className="flex items-center gap-3">
          <p className="font-mono text-sm text-zinc-700 dark:text-zinc-300">
            {shortAddress(address)}
          </p>
          <button
            type="button"
            onClick={disconnect}
            disabled={isDisconnecting}
            className="rounded-md border border-zinc-300 px-3 py-1.5 text-sm font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-600 dark:text-zinc-100 dark:hover:bg-zinc-800"
          >
            {isDisconnecting ? "Disconnecting…" : "Disconnect"}
          </button>
        </div>
        {error ? <p className="text-sm text-red-600">{error}</p> : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <button
        type="button"
        onClick={() => void connect()}
        disabled={isConnecting || !hasInjectedWallet}
        className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
      >
        {isConnecting ? "Connecting…" : "Connect wallet"}
      </button>
      {!hasInjectedWallet ? (
        <p className="text-sm text-zinc-500">
          No injected wallet detected.
        </p>
      ) : null}
      {error ? <p className="text-sm text-red-600">{error}</p> : null}
    </div>
  );
}
