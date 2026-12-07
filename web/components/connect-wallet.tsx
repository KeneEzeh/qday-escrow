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
      <div className="flex flex-col items-stretch gap-2 sm:items-end">
        <div className="flex items-center gap-3">
          <p
            title={address}
            className="max-w-[10rem] truncate font-mono text-xs text-cyan-100/80 sm:max-w-none"
          >
            {shortAddress(address)}
          </p>
          <button
            type="button"
            onClick={disconnect}
            disabled={isDisconnecting}
            className="btn-ghost px-3 py-1.5 text-xs"
          >
            {isDisconnecting ? "Disconnecting…" : "Disconnect"}
          </button>
        </div>
        {error ? <p className="text-sm text-rose-400">{error}</p> : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col items-stretch gap-2 sm:items-end">
      <button
        type="button"
        onClick={() => void connect()}
        disabled={isConnecting || !hasInjectedWallet}
        className="btn-primary"
      >
        {isConnecting ? "Connecting…" : "Connect wallet"}
      </button>
      {!hasInjectedWallet ? (
        <p className="text-xs text-zinc-500">No injected wallet detected.</p>
      ) : null}
      {error ? <p className="text-sm text-rose-400">{error}</p> : null}
    </div>
  );
}
