"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { isAddressEqual } from "viem";
import { useAevumNetwork } from "@/hooks/use-aevum-network";
import { useCreateInvoice } from "@/hooks/use-create-invoice";
import { useEscrowConfig } from "@/hooks/use-escrow-config";
import { useTokenMetadata } from "@/hooks/use-token-metadata";
import { useTusd8Metadata } from "@/hooks/use-tusd8-metadata";
import { useWalletConnection } from "@/hooks/use-wallet-connection";
import { aevum } from "@/lib/chain";
import { publicConfig } from "@/lib/env";
import {
  explorerAddressUrl,
  explorerTxUrl,
  formatTokenAmount,
  shortAddress,
} from "@/lib/format";
import {
  createInvoiceBlocker,
  createInvoiceBlockerMessage,
  parseCreateInvoiceFields,
} from "@/lib/validate-create-invoice";

export function CreateInvoiceForm() {
  const router = useRouter();
  const { address, isConnected } = useWalletConnection();
  const { chainId } = useAevumNetwork();
  const escrow = useEscrowConfig();
  const token = useTokenMetadata(escrow.token);
  const tusd8 = useTusd8Metadata();
  const { phase, createInvoice, reset } = useCreateInvoice(address);

  const [buyerRaw, setBuyerRaw] = useState("");
  const [amountRaw, setAmountRaw] = useState("");
  const [step, setStep] = useState<"edit" | "review">("edit");
  const [submitted, setSubmitted] = useState(false);

  const decimals = token.decimals;
  const symbol = token.symbol ?? tusd8.symbol ?? "tUSD8";

  const escrowStatus = publicConfig.escrow.status;
  const blocker = createInvoiceBlocker({
    seller: isConnected ? address : undefined,
    chainId,
    expectedChainId: aevum.id,
    escrowStatus,
    decimals: escrowStatus === "ok" ? decimals : undefined,
    resolver: escrow.resolver,
  });

  const parsed = useMemo(
    () =>
      parseCreateInvoiceFields({
        buyerRaw,
        amountRaw,
        seller: address,
        resolver: escrow.resolver,
        decimals,
      }),
    [amountRaw, buyerRaw, address, escrow.resolver, decimals],
  );

  const canReview = blocker === null && parsed.ready;
  const busy =
    phase.status === "awaiting-signature" || phase.status === "pending-receipt";

  const tokenMismatch =
    token.tokenAddress !== undefined &&
    publicConfig.tusd8.status === "ok" &&
    !isAddressEqual(token.tokenAddress, publicConfig.tusd8.address);

  function onReview() {
    setSubmitted(true);
    if (!canReview) {
      return;
    }
    setStep("review");
  }

  async function onConfirm() {
    if (!parsed.ready || parsed.buyer.status !== "ok" || parsed.amount.status !== "ok") {
      return;
    }
    const result = await createInvoice({
      buyer: parsed.buyer.address,
      amount: parsed.amount.amount,
    });
    if (result.status === "success") {
      router.push(`/invoices/${result.invoiceId.toString()}?tx=${result.hash}`);
    }
  }

  if (phase.status === "unverified") {
    return (
      <section className="rounded-lg border border-zinc-200 p-6 dark:border-zinc-800">
        <h2 className="text-lg font-medium">Transaction confirmed</h2>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">{phase.message}</p>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
          This was not a revert. Inspect the transaction on the explorer.
        </p>
        <p className="mt-2 break-all font-mono text-xs">
          <a
            href={explorerTxUrl(phase.hash)}
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2"
          >
            {phase.hash}
          </a>
        </p>
        <button
          type="button"
          onClick={() => {
            setStep("edit");
            reset();
          }}
          className="mt-4 rounded-md border border-zinc-300 px-4 py-2 text-sm dark:border-zinc-600"
        >
          Back
        </button>
      </section>
    );
  }

  if (phase.status === "success") {
    const invoiceHref = `/invoices/${phase.invoiceId.toString()}?tx=${phase.hash}`;
    return (
      <section className="rounded-lg border border-zinc-200 p-6 dark:border-zinc-800">
        <h2 className="text-lg font-medium">Invoice created</h2>
        <p className="mt-2 text-sm text-zinc-600 dark:text-zinc-400">
          Invoice {phase.invoiceId.toString()} was confirmed on-chain.
        </p>
        <p className="mt-2 break-all font-mono text-xs">
          <a
            href={explorerTxUrl(phase.hash)}
            target="_blank"
            rel="noreferrer"
            className="underline underline-offset-2"
          >
            {phase.hash}
          </a>
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={() => router.push(invoiceHref)}
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
          >
            View invoice
          </button>
          <button
            type="button"
            onClick={() => {
              setBuyerRaw("");
              setAmountRaw("");
              setStep("edit");
              setSubmitted(false);
              reset();
            }}
            className="rounded-md border border-zinc-300 px-4 py-2 text-sm dark:border-zinc-600"
          >
            Create another
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="rounded-lg border border-zinc-200 p-6 dark:border-zinc-800">
      <h2 className="text-lg font-medium">Create invoice</h2>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        Seller creates an invoice for a buyer to pay in {symbol}. Amounts use{" "}
        {decimals ?? "on-chain"} decimal precision
        {decimals === 6 ? " (tUSD8 uses 6 decimals)" : ""}. Review before the
        wallet prompt. Payment and token approval are not part of this step.
      </p>

      {blocker ? (
        <p className="mt-3 rounded-md bg-zinc-100 px-3 py-2 text-sm text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200">
          {createInvoiceBlockerMessage(blocker)}
        </p>
      ) : null}

      {tokenMismatch ? (
        <p className="mt-3 text-sm text-amber-800 dark:text-amber-200">
          Escrow token is not the configured tUSD8 address. Amounts still use the
          escrow token decimals.
        </p>
      ) : null}

      {step === "edit" ? (
        <form
          className="mt-4 space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            onReview();
          }}
        >
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-zinc-500">Buyer address</span>
            <input
              type="text"
              autoComplete="off"
              spellCheck={false}
              value={buyerRaw}
              disabled={busy || blocker !== null}
              onChange={(event) => setBuyerRaw(event.target.value)}
              placeholder="0x…"
              className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-mono text-sm disabled:opacity-50 dark:border-zinc-600"
            />
            {submitted && parsed.messages.buyer ? (
              <span className="text-red-600">{parsed.messages.buyer}</span>
            ) : null}
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span className="text-zinc-500">Amount ({symbol})</span>
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={amountRaw}
              disabled={busy || blocker !== null}
              onChange={(event) => setAmountRaw(event.target.value)}
              placeholder={decimals === 6 ? "0.000001" : "0"}
              className="rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-mono text-sm disabled:opacity-50 dark:border-zinc-600"
            />
            {submitted && parsed.messages.amount ? (
              <span className="text-red-600">{parsed.messages.amount}</span>
            ) : null}
          </label>
          <button
            type="submit"
            disabled={blocker !== null}
            className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
          >
            Review invoice
          </button>
        </form>
      ) : null}

      {step === "review" && parsed.buyer.status === "ok" && parsed.amount.status === "ok" ? (
        <div className="mt-4 space-y-3 text-sm">
          <h3 className="font-medium">Review</h3>
          <dl className="grid grid-cols-[8rem_1fr] gap-y-2">
            <dt className="text-zinc-500">Buyer</dt>
            <dd className="break-all font-mono">
              <a
                href={explorerAddressUrl(parsed.buyer.address)}
                target="_blank"
                rel="noreferrer"
                className="underline underline-offset-2"
              >
                {parsed.buyer.address}
              </a>
            </dd>
            <dt className="text-zinc-500">Amount</dt>
            <dd>
              {formatTokenAmount(parsed.amount.amount, parsed.amount.decimals)} {symbol}{" "}
              <span className="text-zinc-500">
                ({parsed.amount.amount.toString()} base units)
              </span>
            </dd>
            <dt className="text-zinc-500">Seller</dt>
            <dd className="font-mono">
              {address ? shortAddress(address) : "—"}
            </dd>
            <dt className="text-zinc-500">Escrow</dt>
            <dd className="break-all font-mono text-xs">
              {escrow.escrowAddress ?? "not configured"}
            </dd>
          </dl>
          {phase.status === "awaiting-signature" ? (
            <p>Waiting for wallet confirmation…</p>
          ) : null}
          {phase.status === "pending-receipt" ? (
            <p>
              Submitted. Waiting for confirmation{" "}
              <a
                href={explorerTxUrl(phase.hash)}
                target="_blank"
                rel="noreferrer"
                className="font-mono text-xs underline"
              >
                {phase.hash}
              </a>
            </p>
          ) : null}
          {phase.status === "error" ? (
            <p className="text-red-600">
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
              onClick={() => void onConfirm()}
              disabled={busy || blocker !== null}
              className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
            >
              {busy ? "Working…" : "Confirm in wallet"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setStep("edit");
                reset();
              }}
              className="rounded-md border border-zinc-300 px-4 py-2 text-sm disabled:opacity-50 dark:border-zinc-600"
            >
              Back
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
