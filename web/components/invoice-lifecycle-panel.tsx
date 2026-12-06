"use client";

import { useCallback, useEffect, useState } from "react";
import type { Hash } from "viem";
import { useAevumBlock } from "@/hooks/use-aevum-block";
import { useAevumNetwork } from "@/hooks/use-aevum-network";
import { useEscrowConfig } from "@/hooks/use-escrow-config";
import { useInvoice } from "@/hooks/use-invoice";
import { useInvoiceLifecycle } from "@/hooks/use-invoice-lifecycle";
import { useWalletConnection } from "@/hooks/use-wallet-connection";
import { aevum } from "@/lib/chain";
import { publicConfig } from "@/lib/env";
import { explorerTxUrl } from "@/lib/format";
import {
  availableLifecycleActions,
  isLifecycleBusy,
  lifecycleActionConsequence,
  lifecycleActionLabel,
  type LifecycleAction,
} from "@/lib/invoice-lifecycle";
import type { InvoiceRecord } from "@/lib/invoice-record";

export function InvoiceLifecyclePanel({
  invoiceId,
  invoice,
}: {
  invoiceId: bigint;
  invoice: InvoiceRecord;
}) {
  const { address, isConnected } = useWalletConnection();
  const { chainId } = useAevumNetwork();
  const escrow = useEscrowConfig();
  const block = useAevumBlock();
  const invoiceQuery = useInvoice(invoiceId);
  const refetch = useCallback(async () => {
    await invoiceQuery.refetch();
  }, [invoiceQuery]);
  const { phase, submit, reset, phaseKind } = useInvoiceLifecycle({
    invoiceId,
    connected: address,
    chainId,
    refetch,
  });
  const [pending, setPending] = useState<LifecycleAction | null>(null);

  useEffect(() => {
    setPending(null);
  }, [address, chainId]);

  const actions = availableLifecycleActions({
    connected: isConnected ? address : undefined,
    chainId,
    expectedChainId: aevum.id,
    escrowStatus: publicConfig.escrow.status,
    invoice,
    resolver: escrow.resolver,
    paymentWindow: escrow.paymentWindow,
    confirmWindow: escrow.confirmWindow,
    timestamp: block.timestamp,
  });
  const busy = isLifecycleBusy(phaseKind);

  if (actions.length === 0 && phase.status === "idle") {
    return null;
  }

  return (
    <section className="panel">
      <p className="kicker">Maneuvers</p>
      <h2 className="mt-2 text-xl font-medium text-white">Invoice actions</h2>
      <p className="mt-1 muted">
        Actions follow the on-chain rules. Resolver dispute resolution is a
        separate panel and is not listed here.
      </p>

      {pending ? (
        <div className="mt-4 space-y-3 text-sm" aria-live="polite">
          <h3 className="font-medium text-white">Confirm {lifecycleActionLabel(pending)}</h3>
          <p>{lifecycleActionConsequence(pending)}</p>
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
                    className="break-all font-mono text-xs underline"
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
              onClick={() => void submit(pending)}
              className="btn-primary"
            >
              {busy ? "Working…" : "Confirm in wallet"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setPending(null);
                reset();
              }}
              className="btn-ghost"
            >
              Back
            </button>
          </div>
        </div>
      ) : (
        <ul className="mt-4 space-y-3">
          {actions.map((action) => (
            <li
              key={action}
              className="rounded-xl border border-cyan-200/15 bg-black/25 px-3 py-3 text-sm"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-medium text-white">{lifecycleActionLabel(action)}</p>
                  <p className="mt-1 text-zinc-500">{lifecycleActionConsequence(action)}</p>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    reset();
                    setPending(action);
                  }}
                  className="btn-primary px-3 py-1.5 text-xs"
                >
                  Continue
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {phase.status === "success" ? (
        <TxLine
          label={`${lifecycleActionLabel(phase.action)} confirmed.`}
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
      {phase.status === "error" && pending === null ? (
        <p className="mt-3 text-sm text-rose-400">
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
