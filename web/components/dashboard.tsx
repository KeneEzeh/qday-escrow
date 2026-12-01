"use client";

import { ConnectWallet } from "@/components/connect-wallet";
import { NetworkGate } from "@/components/network-gate";
import { useAevumNetwork } from "@/hooks/use-aevum-network";
import { useWalletConnection } from "@/hooks/use-wallet-connection";
import { aevum } from "@/lib/chain";
import { isEscrowConfigured, publicEnv } from "@/lib/env";

export function Dashboard() {
  const { isConnected, isConnecting, address } = useWalletConnection();
  const { isAevum, isWrongNetwork } = useAevumNetwork();

  return (
    <div className="mx-auto flex min-h-screen max-w-3xl flex-col gap-8 px-6 py-10">
      <header className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-zinc-500">QDay Aevum testnet</p>
          <h1 className="text-2xl font-semibold tracking-tight">tUSD8 Escrow</h1>
        </div>
        <ConnectWallet />
      </header>

      {isConnecting && !isConnected ? (
        <section className="rounded-lg border border-zinc-200 p-6 dark:border-zinc-800">
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Connecting wallet…
          </p>
        </section>
      ) : null}

      {!isConnected && !isConnecting ? (
        <section className="rounded-lg border border-dashed border-zinc-300 p-8 dark:border-zinc-700">
          <h2 className="text-lg font-medium">Welcome</h2>
          <p className="mt-2 max-w-prose text-sm text-zinc-600 dark:text-zinc-400">
            Connect an injected wallet to use the escrow dashboard on{" "}
            {aevum.name}. Invoice actions are not available in this milestone.
          </p>
        </section>
      ) : null}

      {isWrongNetwork ? <NetworkGate /> : null}

      {isAevum && address ? (
        <section className="space-y-4 rounded-lg border border-zinc-200 p-6 dark:border-zinc-800">
          <h2 className="text-lg font-medium">Dashboard</h2>
          <p className="text-sm text-zinc-600 dark:text-zinc-400">
            Connected on {aevum.name} (chain ID {aevum.id}). Invoice
            functionality is not yet available.
          </p>
          {!isEscrowConfigured ? (
            <p className="rounded-md bg-zinc-100 px-3 py-2 text-sm text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200">
              Escrow contract has not been deployed.{" "}
              <code className="font-mono text-xs">NEXT_PUBLIC_ESCROW_ADDRESS</code>{" "}
              is empty.
            </p>
          ) : (
            <p className="font-mono text-xs text-zinc-500">
              Escrow {publicEnv.escrowAddress}
            </p>
          )}
        </section>
      ) : null}
    </div>
  );
}
