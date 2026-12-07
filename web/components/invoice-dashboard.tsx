"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { Address } from "viem";
import { useEscrowConfig } from "@/hooks/use-escrow-config";
import { useInvoiceDiscovery } from "@/hooks/use-invoice-discovery";
import { useTokenMetadata } from "@/hooks/use-token-metadata";
import { useWalletConnection } from "@/hooks/use-wallet-connection";
import {
  formatTokenAmount,
  formatUnixSeconds,
  shortAddress,
} from "@/lib/format";
import { describeInvoiceStatus, invoiceStatus } from "@/lib/invoice-status";
import type { InvoiceSource } from "@/lib/discover-invoices";

type RoleFilter = "all" | InvoiceSource;
type StatusFilter = "all" | "Created" | "Paid" | "Disputed" | "Released" | "Refunded" | "Expired";

const statusFilterValue: Record<Exclude<StatusFilter, "all">, number> = {
  Created: invoiceStatus.Created,
  Paid: invoiceStatus.Paid,
  Disputed: invoiceStatus.Disputed,
  Released: invoiceStatus.Released,
  Refunded: invoiceStatus.Refunded,
  Expired: invoiceStatus.Expired,
};

export function InvoiceDashboard() {
  const { address, isConnected } = useWalletConnection();
  const escrow = useEscrowConfig();
  const discovery = useInvoiceDiscovery(address);
  const token = useTokenMetadata(escrow.token);
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");

  const rows = useMemo(() => {
    const invoices = discovery.data?.invoices ?? [];
    return invoices.filter((item) => {
      if (roleFilter !== "all" && !item.sources.includes(roleFilter)) {
        return false;
      }
      if (statusFilter === "all") {
        return true;
      }
      return item.record.status === statusFilterValue[statusFilter];
    });
  }, [discovery.data?.invoices, roleFilter, statusFilter]);

  if (!isConnected || !address) {
    return null;
  }

  return (
    <section className="panel space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="kicker">Manifest</p>
          <h2 className="mt-2 text-xl font-medium text-white">Your invoices</h2>
          <p className="mt-1 muted">
            Discovered from InvoiceCreated (seller/buyer) and, if you are the
            resolver, InvoiceDisputed. Current fields come from invoices(id).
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
        <p className="text-sm text-zinc-500">Loading invoice events and records…</p>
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

      {discovery.data ? (
        <>
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["all", "All"],
                ["seller", "As seller"],
                ["buyer", "As buyer"],
                ...(discovery.isResolver
                  ? ([["disputed", "Disputed (resolver)"]] as const)
                  : []),
              ] as const
            ).map(([value, label]) => (
              <FilterButton
                key={value}
                active={roleFilter === value}
                onClick={() => setRoleFilter(value)}
              >
                {label}
              </FilterButton>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                "all",
                "Created",
                "Paid",
                "Disputed",
                "Released",
                "Refunded",
                "Expired",
              ] as const
            ).map((value) => (
              <FilterButton
                key={value}
                active={statusFilter === value}
                onClick={() => setStatusFilter(value)}
              >
                {value === "all" ? "Any status" : value}
              </FilterButton>
            ))}
          </div>

          {rows.length === 0 ? (
            <p className="text-sm text-zinc-500">
              No invoices found for this wallet in the scanned block range.
            </p>
          ) : (
            <ul className="divide-y divide-cyan-200/10">
              {rows.map((item) => (
                <InvoiceRow
                  key={item.id.toString()}
                  id={item.id}
                  seller={item.record.seller}
                  buyer={item.record.buyer}
                  amount={item.record.amount}
                  status={item.record.status}
                  createdAt={item.record.createdAt}
                  sources={item.sources}
                  symbol={token.symbol}
                  decimals={token.decimals}
                />
              ))}
            </ul>
          )}
        </>
      ) : null}
    </section>
  );
}

function FilterButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`rounded-full px-3 py-1 text-xs font-medium ${
        active
          ? "bg-amber-300 text-zinc-950"
          : "border border-cyan-200/20 bg-white/5 text-cyan-100"
      }`}
    >
      {children}
    </button>
  );
}

function InvoiceRow({
  id,
  seller,
  buyer,
  amount,
  status,
  createdAt,
  sources,
  symbol,
  decimals,
}: {
  id: bigint;
  seller: Address;
  buyer: Address;
  amount: bigint;
  status: number;
  createdAt: bigint;
  sources: InvoiceSource[];
  symbol?: string;
  decimals?: number;
}) {
  const statusInfo = describeInvoiceStatus(status);
  return (
    <li className="py-3">
      <Link href={`/invoices/${id.toString()}`} className="block hover:opacity-80">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="font-medium text-white">
            Invoice {id.toString()}{" "}
            <span className="chip font-normal normal-case tracking-normal">
              {statusInfo.label}
            </span>
          </p>
          <p className="font-mono text-xs">
            {formatTokenAmount(amount, decimals)} {symbol ?? ""}
          </p>
        </div>
        <p className="mt-1 font-mono text-xs text-zinc-500">
          Seller <span title={seller}>{shortAddress(seller)}</span> · Buyer{" "}
          <span title={buyer}>{shortAddress(buyer)}</span>
        </p>
        <p className="mt-1 text-xs text-zinc-500">
          Created {formatUnixSeconds(createdAt)} · {sources.join(", ")}
        </p>
      </Link>
    </li>
  );
}
