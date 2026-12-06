"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { isAddressEqual } from "viem";
import { ConnectWallet } from "@/components/connect-wallet";
import { InvoicePayPanel } from "@/components/invoice-pay-panel";
import { NetworkGate } from "@/components/network-gate";
import { useAevumBlock } from "@/hooks/use-aevum-block";
import { useAevumNetwork } from "@/hooks/use-aevum-network";
import { useEscrowConfig } from "@/hooks/use-escrow-config";
import { useInvoice } from "@/hooks/use-invoice";
import { useTokenMetadata } from "@/hooks/use-token-metadata";
import { useWalletConnection } from "@/hooks/use-wallet-connection";
import { aevum } from "@/lib/chain";
import { publicConfig } from "@/lib/env";
import {
  confirmDeadline,
  hypotheticalActions,
  paymentDeadline,
  windowTiming,
} from "@/lib/invoice-deadlines";
import { parseInvoiceId } from "@/lib/invoice-id";
import { walletRole, walletRoleLabel } from "@/lib/invoice-role";
import { describeInvoiceStatus, invoiceStatus } from "@/lib/invoice-status";
import {
  explorerAddressUrl,
  explorerTxUrl,
  formatTokenAmount,
  formatUnixSeconds,
  parseTxHash,
  shortAddress,
} from "@/lib/format";

function CreatedTxNotice() {
  const searchParams = useSearchParams();
  const hash = parseTxHash(searchParams.get("tx"));
  if (!hash) {
    return null;
  }
  return (
    <section className="rounded-md bg-zinc-100 px-3 py-2 text-sm text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200">
      Create transaction confirmed.{" "}
      <a
        href={explorerTxUrl(hash)}
        target="_blank"
        rel="noreferrer"
        className="break-all font-mono text-xs underline underline-offset-2"
      >
        {hash}
      </a>
    </section>
  );
}

function timingLabel(kind: ReturnType<typeof windowTiming>["kind"]): string {
  if (kind === "unavailable") {
    return "Unknown (Aevum block time unavailable)";
  }
  if (kind === "open") {
    return "Open";
  }
  return "Closed";
}

export function InvoiceDetail({ rawId }: { rawId: string }) {
  const parsed = parseInvoiceId(rawId);
  const invoiceId = parsed.status === "ok" ? parsed.id : undefined;
  const { address, isConnected } = useWalletConnection();
  const { isWrongNetwork } = useAevumNetwork();
  const escrow = useEscrowConfig();
  const invoiceQuery = useInvoice(invoiceId);
  const block = useAevumBlock();
  const tokenAddress = escrow.token ?? undefined;
  const token = useTokenMetadata(tokenAddress);

  const invoice = invoiceQuery.invoice;
  const statusInfo = invoice
    ? describeInvoiceStatus(invoice.status)
    : undefined;
  const notFound =
    invoice !== undefined && invoice.status === invoiceStatus.None;

  const payBy =
    invoice && escrow.paymentWindow !== undefined
      ? paymentDeadline(invoice.createdAt, escrow.paymentWindow)
      : undefined;
  const confirmBy =
    invoice &&
    invoice.paidAt > BigInt(0) &&
    escrow.confirmWindow !== undefined
      ? confirmDeadline(invoice.paidAt, escrow.confirmWindow)
      : undefined;

  const paymentWindowStatus =
    payBy !== undefined ? windowTiming(block.timestamp, payBy) : undefined;
  const confirmWindowStatus =
    confirmBy !== undefined
      ? windowTiming(block.timestamp, confirmBy)
      : undefined;

  const role =
    invoice && !notFound
      ? walletRole({
          connected: address,
          seller: invoice.seller,
          buyer: invoice.buyer,
          resolver: escrow.resolver,
        })
      : isConnected
        ? "unrelated"
        : "disconnected";

  const actions =
    invoice && !notFound
      ? hypotheticalActions({
          status: invoice.status,
          role,
          payment: paymentWindowStatus ?? {
            kind: "unavailable",
            reason: "block_time_unavailable",
          },
          confirmation: confirmWindowStatus,
        }).filter((action) => action.id !== "payInvoice")
      : [];

  const tokenMismatch =
    escrow.token !== undefined &&
    publicConfig.tusd8.status === "ok" &&
    !isAddressEqual(escrow.token, publicConfig.tusd8.address);

  return (
    <div className="mx-auto flex min-h-screen max-w-3xl flex-col gap-8 px-6 py-10">
      <header className="flex items-start justify-between gap-4">
        <div>
          <Link
            href="/"
            className="text-sm text-zinc-500 underline underline-offset-2"
          >
            Back to dashboard
          </Link>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">
            Invoice {parsed.status === "ok" ? parsed.id.toString() : rawId}
          </h1>
        </div>
        <ConnectWallet />
      </header>

      {isWrongNetwork ? <NetworkGate /> : null}

      <CreatedTxNotice />

      {parsed.status === "invalid" ? (
        <section className="rounded-lg border border-red-300 bg-red-50 p-6 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
          Invalid invoice ID. Use a positive integer such as{" "}
          <code className="font-mono">/invoices/1</code>. Zero, decimals, and
          non-numeric values are rejected.
        </section>
      ) : null}

      {publicConfig.escrow.status === "missing" ? (
        <section className="rounded-md bg-zinc-100 px-3 py-2 text-sm text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200">
          Escrow contract has not been deployed.{" "}
          <code className="font-mono text-xs">NEXT_PUBLIC_ESCROW_ADDRESS</code>{" "}
          is empty. Invoice reads are skipped.
        </section>
      ) : null}

      {publicConfig.escrow.status === "invalid" ? (
        <section className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200">
          Escrow address is invalid and will not be used:{" "}
          <code className="font-mono text-xs">{publicConfig.escrow.raw}</code>
        </section>
      ) : null}

      {parsed.status === "ok" && invoiceQuery.escrowAddress ? (
        <section className="space-y-4 rounded-lg border border-zinc-200 p-6 dark:border-zinc-800">
          {invoiceQuery.isLoading ? (
            <p className="text-sm text-zinc-500">Loading invoice…</p>
          ) : null}

          {invoiceQuery.isError ? (
            <p className="text-sm text-red-600">
              Failed to read invoice:{" "}
              {invoiceQuery.error?.message ?? "unknown error"}
            </p>
          ) : null}

          {notFound ? (
            <p className="text-sm font-medium">Invoice not found.</p>
          ) : null}

          {invoice && !notFound && statusInfo ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-3">
                <span className="rounded-full bg-zinc-100 px-3 py-1 text-sm font-medium dark:bg-zinc-800">
                  {statusInfo.label}
                </span>
                {!statusInfo.known ? (
                  <span className="text-sm text-amber-700">
                    Status value is not in the Solidity enum.
                  </span>
                ) : null}
              </div>

              <dl className="grid gap-3 text-sm">
                <Row label="Invoice ID">{invoiceId?.toString()}</Row>
                <Row label="Amount">
                  {formatTokenAmount(invoice.amount, token.decimals)}{" "}
                  {token.symbol ?? ""}
                  {token.decimals === undefined ? null : (
                    <span className="text-zinc-500">
                      {" "}
                      ({token.decimals} decimals)
                    </span>
                  )}
                </Row>
                <Row label="Seller">
                  <AddressLink address={invoice.seller} />
                </Row>
                <Row label="Buyer">
                  <AddressLink address={invoice.buyer} />
                </Row>
                {escrow.resolver ? (
                  <Row label="Resolver">
                    <AddressLink address={escrow.resolver} />
                  </Row>
                ) : null}
                {tokenAddress ? (
                  <Row label="Token">
                    <AddressLink address={tokenAddress} />
                    {token.name ? ` (${token.name})` : null}
                  </Row>
                ) : null}
                {escrow.escrowAddress ? (
                  <Row label="Escrow">
                    <AddressLink address={escrow.escrowAddress} />
                  </Row>
                ) : null}
                <Row label="Created">{formatUnixSeconds(invoice.createdAt)}</Row>
                {payBy !== undefined ? (
                  <Row label="Payment deadline">{formatUnixSeconds(payBy)}</Row>
                ) : null}
                {paymentWindowStatus ? (
                  <Row label="Payment window">
                    {timingLabel(paymentWindowStatus.kind)}
                    {paymentWindowStatus.kind === "open"
                      ? " — pay permitted while timestamp < deadline"
                      : paymentWindowStatus.kind === "closed"
                        ? " — expire permitted at timestamp ≥ deadline"
                        : null}
                  </Row>
                ) : null}
                {invoice.paidAt > BigInt(0) ? (
                  <Row label="Paid at">{formatUnixSeconds(invoice.paidAt)}</Row>
                ) : (
                  <Row label="Paid at">Not paid</Row>
                )}
                {confirmBy !== undefined ? (
                  <Row label="Confirmation deadline">
                    {formatUnixSeconds(confirmBy)}
                  </Row>
                ) : (
                  <Row label="Confirmation deadline">
                    Not applicable until paid
                  </Row>
                )}
                {confirmWindowStatus ? (
                  <Row label="Confirmation window">
                    {timingLabel(confirmWindowStatus.kind)}
                    {confirmWindowStatus.kind === "open"
                      ? " — refund/dispute while timestamp < deadline; confirm has no time gate"
                      : confirmWindowStatus.kind === "closed"
                        ? " — seller claim permitted at timestamp ≥ deadline"
                        : null}
                  </Row>
                ) : null}
                <Row label="Chain time">
                  {block.timestamp !== undefined
                    ? `${formatUnixSeconds(block.timestamp)} (block ${block.number?.toString() ?? "—"})`
                    : block.isError
                      ? "Unavailable (RPC error)"
                      : "Loading Aevum block…"}
                </Row>
                <Row label="Your role">{walletRoleLabel[role]}</Row>
              </dl>

              {tokenMismatch ? (
                <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm dark:border-amber-700 dark:bg-amber-950/40">
                  Escrow token() does not match configured tUSD8.
                </p>
              ) : null}

              {invoiceId !== undefined && invoice && !notFound ? (
                <InvoicePayPanel
                  invoiceId={invoiceId}
                  invoice={invoice}
                  tokenSymbol={token.symbol}
                  tokenDecimals={token.decimals}
                />
              ) : null}

              {actions.length > 0 ? (
                <div>
                  <h2 className="text-sm font-medium">
                    Other contract actions (not enabled in this milestone)
                  </h2>
                  <ul className="mt-2 space-y-2 text-sm">
                    {actions.map((action) => (
                      <li
                        key={action.id}
                        className="rounded-md border border-zinc-200 px-3 py-2 dark:border-zinc-800"
                      >
                        <span className="font-medium">{action.label}</span>
                        {action.available ? (
                          <span className="ml-2 text-emerald-700">would be available</span>
                        ) : (
                          <span className="ml-2 text-zinc-500">not available</span>
                        )}
                        <p className="mt-1 text-zinc-500">{action.detail}</p>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              <p className="text-xs text-zinc-500">
                Buyer payment is available on {aevum.name}. Delivery
                confirmation, refunds, disputes, and resolver actions are not.
              </p>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

function Row({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
      <dt className="w-48 shrink-0 text-zinc-500">{label}</dt>
      <dd className="break-all font-mono text-xs">{children}</dd>
    </div>
  );
}

function AddressLink({ address }: { address: `0x${string}` }) {
  return (
    <a
      className="underline underline-offset-2"
      href={explorerAddressUrl(address)}
      rel="noreferrer"
      target="_blank"
    >
      {address}{" "}
      <span className="text-zinc-500">({shortAddress(address)})</span>
    </a>
  );
}
