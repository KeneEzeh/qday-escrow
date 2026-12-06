"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useEscrowConfig } from "@/hooks/use-escrow-config";
import { useInvoiceDiscovery } from "@/hooks/use-invoice-discovery";
import { useTokenMetadata } from "@/hooks/use-token-metadata";
import { useWalletConnection } from "@/hooks/use-wallet-connection";
import { formatTokenAmount, formatUnixSeconds, shortAddress } from "@/lib/format";
import { describeInvoiceStatus } from "@/lib/invoice-status";
import { filterDisputedInvoices } from "@/lib/resolve-dispute";

export function ResolverDisputes() {
  const { address, isConnected } = useWalletConnection();
  const escrow = useEscrowConfig();
  const discovery = useInvoiceDiscovery(address);
  const token = useTokenMetadata(escrow.token);

  const disputed = useMemo(
    () => filterDisputedInvoices(discovery.data?.invoices ?? []),
    [discovery.data?.invoices],
  );

  if (!isConnected || !address || !discovery.isResolver) {
    return null;
  }

  return (
    <section className="panel space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="kicker">Adjudication</p>
          <h2 className="mt-2 text-xl font-medium text-white">Disputed invoices</h2>
          <p className="mt-1 muted">
            Shown only when your connected wallet matches on-chain resolver().
            Rows are current invoices(id) records in Disputed status from F4
            discovery. The resolver has exclusive authority to decide each
            outcome.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void discovery.refetch()}
          disabled={discovery.isFetching || discovery.escrowAddress === undefined}
          className="btn-ghost px-3 py-1.5 text-xs"
        >
          {discovery.isFetching ? "Refreshing…" : "Refresh"}
        </button>
      </div>

      {discovery.escrowAddress === undefined ? (
        <p className="muted">
          Escrow is not configured. Discovery does not query the chain.
        </p>
      ) : null}

      {discovery.isLoading ? (
        <p className="text-sm text-zinc-500">Loading disputed invoices…</p>
      ) : null}

      {discovery.isError ? (
        <p className="notice-error">
          Discovery failed: {discovery.error?.message ?? "unknown error"}. Results
          are not shown as complete.
        </p>
      ) : null}

      {discovery.data && !discovery.data.complete ? (
        <div className="notice-warn">
          <p className="font-medium">Results may be incomplete</p>
          <ul className="mt-1 list-disc pl-5">
            {discovery.data.incompleteReasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {discovery.data?.readFailures.length ? (
        <div className="text-sm text-rose-300">
          Failed invoices(id) reads:{" "}
          {discovery.data.readFailures
            .map((failure) => `#${failure.id.toString()}: ${failure.message}`)
            .join("; ")}
        </div>
      ) : null}

      {discovery.data && disputed.length === 0 ? (
        <p className="text-sm text-zinc-500">
          No currently Disputed invoices in the scanned range.
        </p>
      ) : null}

      {disputed.length > 0 ? (
        <ul className="divide-y divide-cyan-200/10">
          {disputed.map((item) => {
            const statusInfo = describeInvoiceStatus(item.record.status);
            return (
              <li key={item.id.toString()} className="py-3">
                <Link
                  href={`/invoices/${item.id.toString()}`}
                  className="block hover:opacity-80"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <p className="font-medium text-white">
                      Invoice {item.id.toString()}{" "}
                      <span className="chip font-normal normal-case tracking-normal">
                        {statusInfo.label}
                      </span>
                    </p>
                    <p className="font-mono text-xs">
                      {formatTokenAmount(item.record.amount, token.decimals)}{" "}
                      {token.symbol ?? ""}
                    </p>
                  </div>
                  <p className="mt-1 font-mono text-xs text-zinc-500">
                    Seller{" "}
                    <span title={item.record.seller}>
                      {shortAddress(item.record.seller)}
                    </span>{" "}
                    · Buyer{" "}
                    <span title={item.record.buyer}>
                      {shortAddress(item.record.buyer)}
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-zinc-500">
                    Created {formatUnixSeconds(item.record.createdAt)}
                    {item.record.paidAt > BigInt(0)
                      ? ` · Paid ${formatUnixSeconds(item.record.paidAt)}`
                      : ""}
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
