"use client";

import { useCallback, useEffect, useState } from "react";
import type { Hash } from "viem";
import { useAevumNetwork } from "@/hooks/use-aevum-network";
import { useEscrowConfig } from "@/hooks/use-escrow-config";
import { useInvoice } from "@/hooks/use-invoice";
import { useResolveDispute } from "@/hooks/use-resolve-dispute";
import { useWalletConnection } from "@/hooks/use-wallet-connection";
import { aevum } from "@/lib/chain";
import { publicConfig } from "@/lib/env";
import {
  explorerAddressUrl,
  explorerTxUrl,
  formatTokenAmount,
  formatUnixSeconds,
  shortAddress,
} from "@/lib/format";
import type { InvoiceRecord } from "@/lib/invoice-record";
import { describeInvoiceStatus, invoiceStatus } from "@/lib/invoice-status";
import {
  evaluateResolveDispute,
  expectedStatusAfterResolve,
  isResolveBusy,
  resolveBlockerMessage,
  resolveOutcomeLabel,
  type ResolveOutcome,
} from "@/lib/resolve-dispute";

export function ResolverDisputePanel({
  invoiceId,
  invoice,
  tokenSymbol,
  tokenDecimals,
}: {
  invoiceId: bigint;
  invoice: InvoiceRecord;
  tokenSymbol?: string;
  tokenDecimals?: number;
}) {
  const { address, isConnected } = useWalletConnection();
  const { chainId } = useAevumNetwork();
  const escrow = useEscrowConfig();
  const invoiceQuery = useInvoice(invoiceId);
  const refetch = useCallback(async () => {
    await invoiceQuery.refetch();
  }, [invoiceQuery]);
  const { phase, resolve, reset, phaseKind } = useResolveDispute({
    invoiceId,
    connected: address,
    chainId,
    refetch,
  });
  const [review, setReview] = useState<ResolveOutcome | null>(null);

  useEffect(() => {
    setReview(null);
  }, [address, chainId]);

  const evaluation = evaluateResolveDispute({
    connected: isConnected ? address : undefined,
    chainId,
    expectedChainId: aevum.id,
    escrowStatus: publicConfig.escrow.status,
    onChainResolver: escrow.resolver,
    invoice,
  });
  const busy = isResolveBusy(phaseKind);
  const symbol = tokenSymbol ?? "token";

  if (!evaluation.ok && evaluation.blocker === "not-resolver") {
    return null;
  }
  if (!evaluation.ok && evaluation.blocker === "wallet-disconnected") {
    return null;
  }
  if (!evaluation.ok && evaluation.blocker === "wrong-chain") {
    return null;
  }
  if (invoice.status !== invoiceStatus.Disputed && phase.status === "idle") {
    return null;
  }
  if (!evaluation.ok && evaluation.blocker === "not-disputed" && phase.status === "idle") {
    return null;
  }

  return (
    <section className="panel">
      <p className="kicker">Judgment</p>
      <h2 className="mt-2 text-xl font-medium text-white">Resolve dispute</h2>
      <p className="mt-1 muted">
        The contract&apos;s resolver has exclusive authority to decide this
        outcome. Buyers and sellers cannot call resolveDispute.
      </p>

      <dl className="mt-4 grid grid-cols-[8rem_1fr] gap-y-2 text-sm">
        <dt className="text-zinc-500">Invoice</dt>
        <dd className="font-mono">{invoiceId.toString()}</dd>
        <dt className="text-zinc-500">Status</dt>
        <dd>{describeInvoiceStatus(invoice.status).label}</dd>
        <dt className="text-zinc-500">Seller</dt>
        <dd className="break-all font-mono text-xs">
          <a
            href={explorerAddressUrl(invoice.seller)}
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2"
          >
            {invoice.seller}
          </a>{" "}
          ({shortAddress(invoice.seller)})
        </dd>
        <dt className="text-zinc-500">Buyer</dt>
        <dd className="break-all font-mono text-xs">
          <a
            href={explorerAddressUrl(invoice.buyer)}
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2"
          >
            {invoice.buyer}
          </a>{" "}
          ({shortAddress(invoice.buyer)})
        </dd>
        <dt className="text-zinc-500">Amount</dt>
        <dd className="font-mono">
          {formatTokenAmount(invoice.amount, tokenDecimals)} {symbol}
        </dd>
        <dt className="text-zinc-500">Created</dt>
        <dd>{formatUnixSeconds(invoice.createdAt)}</dd>
        <dt className="text-zinc-500">Paid at</dt>
        <dd>
          {invoice.paidAt > BigInt(0) ? formatUnixSeconds(invoice.paidAt) : "—"}
        </dd>
      </dl>

      {!evaluation.ok ? (
        <p className="mt-3 notice">
          {resolveBlockerMessage(evaluation.blocker)}
        </p>
      ) : null}

      {review && evaluation.ok ? (
        <div className="mt-4 space-y-3 text-sm">
          <h3 className="font-medium text-white">Review resolution</h3>
          <dl className="grid grid-cols-[10rem_1fr] gap-y-2">
            <dt className="text-zinc-500">Invoice ID</dt>
            <dd className="font-mono">{invoiceId.toString()}</dd>
            <dt className="text-zinc-500">Buyer</dt>
            <dd className="break-all font-mono text-xs">{invoice.buyer}</dd>
            <dt className="text-zinc-500">Seller</dt>
            <dd className="break-all font-mono text-xs">{invoice.seller}</dd>
            <dt className="text-zinc-500">Amount</dt>
            <dd>
              {formatTokenAmount(invoice.amount, tokenDecimals)} {symbol}
            </dd>
            <dt className="text-zinc-500">Selected outcome</dt>
            <dd>{resolveOutcomeLabel(review)}</dd>
            <dt className="text-zinc-500">Expected status</dt>
            <dd>
              {expectedStatusAfterResolve(review) === invoiceStatus.Released
                ? "Released"
                : "Refunded"}
            </dd>
          </dl>
          {phase.status === "awaiting-signature" ? (
            <p>Waiting for wallet confirmation…</p>
          ) : null}
          {phase.status === "pending-receipt" ? (
            <TxLine label="Submitted. Waiting for confirmation." hash={phase.hash} />
          ) : null}
          {phase.status === "error" ? (
            <p className="text-rose-400">
              {phase.message}
              {phase.hash ? (
                <>
                  {" "}
                  <a
                    href={explorerTxUrl(phase.hash)}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-xs underline"
                  >
                    {phase.hash}
                  </a>
                </>
              ) : null}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              disabled={busy}
              onClick={() => void resolve(review)}
              className="btn-primary"
            >
              {busy ? "Working…" : "Confirm in wallet"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setReview(null);
                reset();
              }}
              className="btn-ghost"
            >
              Back
            </button>
          </div>
        </div>
      ) : evaluation.ok ? (
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              reset();
              setReview("release-to-seller");
            }}
            className="btn-primary"
          >
            Release funds to seller
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              reset();
              setReview("refund-buyer");
            }}
            className="btn-ghost"
          >
            Refund buyer
          </button>
        </div>
      ) : null}

      {phase.status === "success" ? (
        <TxLine
          label={`${resolveOutcomeLabel(phase.outcome)} confirmed.`}
          hash={phase.hash}
        />
      ) : null}
      {phase.status === "unverified" ? (
        <TxLine label={phase.message} hash={phase.hash} />
      ) : null}
      {phase.status === "unattributed" ? (
        <TxLine label={phase.message} hash={phase.hash} />
      ) : null}
      {phase.status === "status-unavailable" ? (
        <TxLine label={phase.message} hash={phase.hash} />
      ) : null}
    </section>
  );
}

function TxLine({ label, hash }: { label: string; hash: Hash }) {
  return (
    <p className="mt-3 text-sm">
      {label}{" "}
      <a
        href={explorerTxUrl(hash)}
        target="_blank"
        rel="noreferrer"
        className="break-all font-mono text-xs underline underline-offset-2"
      >
        {hash}
      </a>
    </p>
  );
}
