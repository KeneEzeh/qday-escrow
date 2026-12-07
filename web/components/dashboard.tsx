"use client";

import { AppShell } from "@/components/app-shell";
import { ContractConfig } from "@/components/contract-config";
import { CreateInvoiceForm } from "@/components/create-invoice-form";
import { InvoiceDashboard } from "@/components/invoice-dashboard";
import { ResolverDisputes } from "@/components/resolver-disputes";
import { InvoiceLookup } from "@/components/invoice-lookup";
import { NetworkGate } from "@/components/network-gate";
import { useAevumNetwork } from "@/hooks/use-aevum-network";
import { useWalletConnection } from "@/hooks/use-wallet-connection";
import { aevum } from "@/lib/chain";

export function Dashboard() {
  const { isConnected, isConnecting, address } = useWalletConnection();
  const { isAevum, isWrongNetwork } = useAevumNetwork();

  return (
    <AppShell
      eyebrow={`Waypoint ${aevum.id} · ${aevum.name}`}
      title="tUSD8 Escrow"
      lead="Chart invoices on QDay Aevum. tUSD8 is locked in contract until confirm, claim, refund, expiry, or the designated resolver."
    >
      <div className="flex flex-wrap gap-2">
        <span className="chip">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-300" />
          Testnet
        </span>
        <span className="chip">tUSD8 · 6 decimals</span>
        <span className="chip">Chain {aevum.id}</span>
        {isAevum && address ? (
          <span className="chip">
            <span className="h-1.5 w-1.5 rounded-full bg-cyan-300" />
            On Aevum
          </span>
        ) : null}
      </div>

      <ContractConfig />

      <InvoiceLookup />

      {isConnecting && !isConnected ? (
        <section className="panel">
          <p className="kicker">Link</p>
          <p className="mt-2 text-sm text-zinc-300">Connecting wallet…</p>
        </section>
      ) : null}

      {!isConnected && !isConnecting ? (
        <section className="panel">
          <p className="kicker">Mission brief</p>
          <h2 className="mt-2 text-xl font-medium text-white">Welcome</h2>
          <p className="mt-2 max-w-prose text-sm leading-relaxed text-zinc-400">
            Connect an injected wallet to create or pay invoices on {aevum.name}.
            Contract configuration and invoice lookup are read-only and do not
            require a wallet.
          </p>
        </section>
      ) : null}

      {isWrongNetwork ? <NetworkGate /> : null}

      {isAevum && address ? (
        <p className="font-mono text-xs tracking-wide text-cyan-200/70">
          Linked on {aevum.name} · chain {aevum.id}
        </p>
      ) : null}

      {isConnected && address ? <CreateInvoiceForm /> : null}

      {isConnected && address ? <ResolverDisputes /> : null}

      {isConnected && address ? <InvoiceDashboard /> : null}
    </AppShell>
  );
}
