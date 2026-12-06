"use client";

import { useCallback } from "react";
import type { Hash } from "viem";
import { useAevumBlock } from "@/hooks/use-aevum-block";
import { useAevumNetwork } from "@/hooks/use-aevum-network";
import { useBuyerFunds } from "@/hooks/use-buyer-funds";
import { useEscrowConfig } from "@/hooks/use-escrow-config";
import { useInvoice } from "@/hooks/use-invoice";
import { usePayInvoice } from "@/hooks/use-pay-invoice";
import { useWalletConnection } from "@/hooks/use-wallet-connection";
import { aevum } from "@/lib/chain";
import { publicConfig } from "@/lib/env";
import { explorerTxUrl, formatTokenAmount } from "@/lib/format";
import type { InvoiceRecord } from "@/lib/invoice-record";
import {
  evaluatePay,
  isPayBusy,
  payBlockerMessage,
} from "@/lib/pay-invoice";

export function InvoicePayPanel({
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
  const block = useAevumBlock();
  const invoiceQuery = useInvoice(invoiceId);
  const funds = useBuyerFunds({
    tokenAddress: escrow.token,
    buyer: address,
    escrowAddress: escrow.escrowAddress,
    enabled: isConnected,
  });
  const refetch = useCallback(async () => {
    await Promise.all([invoiceQuery.refetch(), funds.refetch()]);
  }, [funds, invoiceQuery]);
  const { phase, approve, pay, reset, phaseKind } = usePayInvoice({
    invoiceId,
    connected: address,
    chainId,
    refetch,
  });

  const evaluation = evaluatePay({
    connected: isConnected ? address : undefined,
    chainId,
    expectedChainId: aevum.id,
    escrowStatus: publicConfig.escrow.status,
    tokenAddress: escrow.token,
    invoice,
    resolver: escrow.resolver,
    paymentWindow: escrow.paymentWindow,
    timestamp: block.timestamp,
    balance: funds.balance,
    allowance: funds.allowance,
  });
  const busy = isPayBusy(phaseKind);
  const symbol = tokenSymbol ?? "token";
  const showActions = evaluation.role === "buyer";

  return (
    <section className="rounded-lg border border-zinc-200 p-6 dark:border-zinc-800">
      <h2 className="text-lg font-medium">Pay invoice</h2>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        Buyer pays the exact invoice amount in {symbol}. Approval uses that
        exact amount only. Payment is a separate confirmation.
      </p>

      <dl className="mt-4 grid grid-cols-[9rem_1fr] gap-y-2 text-sm">
        <dt className="text-zinc-500">Required</dt>
        <dd className="font-mono">
          {formatTokenAmount(invoice.amount, tokenDecimals)} {symbol}
        </dd>
        <dt className="text-zinc-500">Balance</dt>
        <dd className="font-mono">
          {funds.balance === undefined
            ? showActions
              ? funds.isLoading
                ? "Loading…"
                : "—"
              : "—"
            : `${formatTokenAmount(funds.balance, tokenDecimals)} ${symbol}`}
        </dd>
        <dt className="text-zinc-500">Allowance</dt>
        <dd className="font-mono">
          {funds.allowance === undefined
            ? showActions
              ? funds.isLoading
                ? "Loading…"
                : "—"
              : "—"
            : `${formatTokenAmount(funds.allowance, tokenDecimals)} ${symbol}`}
        </dd>
        <dt className="text-zinc-500">Approval</dt>
        <dd>
          {evaluation.approvalRequired ? "Required (exact amount)" : "Not required"}
        </dd>
      </dl>

      {evaluation.blocker ? (
        <p className="mt-3 rounded-md bg-zinc-100 px-3 py-2 text-sm text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200">
          {payBlockerMessage(evaluation.blocker)}
        </p>
      ) : null}

      {phase.status === "approving-signature" ? (
        <p className="mt-3 text-sm">Waiting for approval signature…</p>
      ) : null}
      {phase.status === "approving-receipt" ? (
        <TxLine label="Approval submitted. Waiting for confirmation." hash={phase.hash} />
      ) : null}
      {phase.status === "approved" ? (
        <TxLine
          label="Approval confirmed. Confirm payment separately — approval is not payment."
          hash={phase.hash}
        />
      ) : null}
      {phase.status === "paying-signature" ? (
        <p className="mt-3 text-sm">Waiting for payment signature…</p>
      ) : null}
      {phase.status === "paying-receipt" ? (
        <TxLine label="Payment submitted. Waiting for confirmation." hash={phase.hash} />
      ) : null}
      {phase.status === "paid" ? (
        <TxLine label="Payment confirmed. Invoice status is Paid." hash={phase.hash} />
      ) : null}
      {phase.status === "unverified" ? (
        <TxLine label={phase.message} hash={phase.hash} />
      ) : null}
      {phase.status === "error" ? (
        <p className="mt-3 text-sm text-red-600">
          {phase.message}
          {phase.hash ? (
            <>
              {" "}
              <a
                href={explorerTxUrl(phase.hash)}
                target="_blank"
                rel="noreferrer"
                className="break-all font-mono text-xs underline"
              >
                {phase.hash}
              </a>
            </>
          ) : null}
        </p>
      ) : null}

      {showActions ? (
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            disabled={busy || !evaluation.canApprove}
            onClick={() => void approve()}
            className="rounded-md border border-zinc-300 px-4 py-2 text-sm disabled:opacity-50 dark:border-zinc-600"
          >
            {busy && (phaseKind === "approving-signature" || phaseKind === "approving-receipt")
              ? "Approving…"
              : `Approve ${formatTokenAmount(invoice.amount, tokenDecimals)} ${symbol}`}
          </button>
          <button
            type="button"
            disabled={busy || !evaluation.canPay}
            onClick={() => void pay()}
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {busy && (phaseKind === "paying-signature" || phaseKind === "paying-receipt")
              ? "Paying…"
              : "Confirm payment"}
          </button>
          {phase.status === "error" || phase.status === "approved" || phase.status === "unverified" ? (
            <button
              type="button"
              disabled={busy}
              onClick={reset}
              className="rounded-md border border-zinc-300 px-4 py-2 text-sm disabled:opacity-50 dark:border-zinc-600"
            >
              Reset status
            </button>
          ) : null}
        </div>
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
