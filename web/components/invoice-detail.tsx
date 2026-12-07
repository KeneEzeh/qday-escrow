"use client";

import type { ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { isAddressEqual } from "viem";
import { AppShell } from "@/components/app-shell";
import { InvoiceLifecyclePanel } from "@/components/invoice-lifecycle-panel";
import { InvoicePayPanel } from "@/components/invoice-pay-panel";
import { ResolverDisputePanel } from "@/components/resolver-dispute-panel";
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
    <section className="notice">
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

  const tokenMismatch =
    escrow.token !== undefined &&
    publicConfig.tusd8.status === "ok" &&
    !isAddressEqual(escrow.token, publicConfig.tusd8.address);

  return (
    <AppShell
      back={{ href: "/", label: "Back to dashboard" }}
      eyebrow="Invoice telemetry"
      title={`Invoice ${parsed.status === "ok" ? parsed.id.toString() : rawId}`}
      lead="Read status, windows, and party actions against Aevum chain time."
    >
      {isWrongNetwork ? <NetworkGate /> : null}

      <CreatedTxNotice />

      {parsed.status === "invalid" ? (
        <section className="panel notice-error">
          Invalid invoice ID. Use a positive integer such as{" "}
          <code className="font-mono">/invoices/1</code>. Zero, decimals, and
          non-numeric values are rejected.
        </section>
      ) : null}

      {publicConfig.escrow.status === "missing" ? (
        <section className="notice">
          Escrow contract has not been deployed.{" "}
          <code className="font-mono text-xs">NEXT_PUBLIC_ESCROW_ADDRESS</code>{" "}
          is empty. Invoice reads are skipped.
        </section>
      ) : null}

      {publicConfig.escrow.status === "invalid" ? (
        <section className="notice-error">
          Escrow address is invalid and will not be used:{" "}
          <code className="font-mono text-xs">{publicConfig.escrow.raw}</code>
        </section>
      ) : null}

      {parsed.status === "ok" && invoiceQuery.escrowAddress ? (
        <section className="panel space-y-4">
          {invoiceQuery.isLoading ? (
            <p className="text-sm text-zinc-500">Loading invoice…</p>
          ) : null}

          {invoiceQuery.isError ? (
            <p className="text-sm text-rose-400">
              Failed to read invoice:{" "}
              {invoiceQuery.error?.message ?? "unknown error"}
            </p>
          ) : null}

          {notFound ? (
            <p className="text-sm font-medium text-white">Invoice not found.</p>
          ) : null}

          {invoice && !notFound && statusInfo ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-3">
                <span className="chip">
                  {statusInfo.label}
                </span>
                {!statusInfo.known ? (
                  <span className="text-sm text-amber-200">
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
                <p className="notice-warn">
                  Escrow token() does not match configured tUSD8.
                </p>
              ) : null}

              {invoiceId !== undefined && invoice && !notFound && statusInfo.known ? (
                <InvoicePayPanel
                  invoiceId={invoiceId}
                  invoice={invoice}
                  tokenSymbol={token.symbol}
                  tokenDecimals={token.decimals}
                />
              ) : null}

              {invoiceId !== undefined && invoice && !notFound && statusInfo.known ? (
                <InvoiceLifecyclePanel invoiceId={invoiceId} invoice={invoice} />
              ) : null}

              {invoiceId !== undefined && invoice && !notFound && statusInfo.known ? (
                <ResolverDisputePanel
                  invoiceId={invoiceId}
                  invoice={invoice}
                  tokenSymbol={token.symbol}
                  tokenDecimals={token.decimals}
                />
              ) : null}

              <p className="text-xs text-zinc-500">
                Payment, party lifecycle actions, and resolver dispute resolution
                are available on {aevum.name}.
              </p>
            </div>
          ) : null}
        </section>
      ) : null}
    </AppShell>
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
