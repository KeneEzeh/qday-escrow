"use client";

import { ConnectWallet } from "@/components/connect-wallet";
import { ContractConfig } from "@/components/contract-config";
import { CreateInvoiceForm } from "@/components/create-invoice-form";
import { InvoiceDashboard } from "@/components/invoice-dashboard";
import { InvoiceLookup } from "@/components/invoice-lookup";
import { NetworkGate } from "@/components/network-gate";
import { useAevumNetwork } from "@/hooks/use-aevum-network";
import { useWalletConnection } from "@/hooks/use-wallet-connection";
import { aevum } from "@/lib/chain";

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

      <ContractConfig />

      <InvoiceLookup />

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
            Connect an injected wallet to create or pay invoices on {aevum.name}.
            Contract configuration and invoice lookup are read-only and do not
            require a wallet.
          </p>
        </section>
      ) : null}

      {isWrongNetwork ? <NetworkGate /> : null}

      {isAevum && address ? (
        <p className="text-sm text-zinc-600 dark:text-zinc-400">
          Connected on {aevum.name} (chain ID {aevum.id}).
        </p>
      ) : null}

      {isConnected && address ? <CreateInvoiceForm /> : null}

      {isConnected && address ? <InvoiceDashboard /> : null}
    </div>
  );
}
