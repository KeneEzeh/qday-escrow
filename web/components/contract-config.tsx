"use client";

import type { ReactNode } from "react";
import { isAddressEqual } from "viem";
import { useEscrowConfig } from "@/hooks/use-escrow-config";
import { useTusd8Metadata } from "@/hooks/use-tusd8-metadata";
import { publicConfig } from "@/lib/env";
import { explorerAddressUrl, formatWindowSeconds, shortAddress } from "@/lib/format";

export function ContractConfig() {
  const escrow = useEscrowConfig();
  const tusd8 = useTusd8Metadata();

  const tokenMismatch =
    escrow.token !== undefined &&
    tusd8.tusd8Address !== undefined &&
    !isAddressEqual(escrow.token, tusd8.tusd8Address);

  return (
    <section className="panel space-y-4">
      <p className="kicker">Telemetry</p>
      <h2 className="text-xl font-medium text-white">Contract configuration</h2>

      {publicConfig.errors.length > 0 ? (
        <ul className="notice-error space-y-1">
          {publicConfig.errors.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      ) : null}

      {publicConfig.escrow.status === "missing" ? (
        <p className="notice">
          Escrow contract has not been deployed.{" "}
          <code className="font-mono text-xs">NEXT_PUBLIC_ESCROW_ADDRESS</code> is
          empty. Escrow reads are skipped.
        </p>
      ) : null}

      {publicConfig.escrow.status === "invalid" ? (
        <p className="notice-error">
          Escrow address is invalid and will not be used:{" "}
          <code className="font-mono text-xs">{publicConfig.escrow.raw}</code>
        </p>
      ) : null}

      {escrow.escrowAddress ? (
        <dl className="grid gap-2 text-sm">
          <ConfigRow label="Escrow">
            <a
              className="font-mono text-xs underline underline-offset-2"
              href={explorerAddressUrl(escrow.escrowAddress)}
              rel="noreferrer"
              target="_blank"
            >
              {escrow.escrowAddress}
            </a>
          </ConfigRow>
          {escrow.isLoading ? (
            <p className="text-zinc-500">Loading escrow configuration…</p>
          ) : null}
          {escrow.isError ? (
            <p className="text-rose-400">
              Failed to read escrow: {escrow.error?.message ?? "unknown error"}
            </p>
          ) : null}
          {escrow.token ? (
            <ConfigRow label="token()">{escrow.token}</ConfigRow>
          ) : null}
          {escrow.resolver ? (
            <ConfigRow label="resolver()">{escrow.resolver}</ConfigRow>
          ) : null}
          {escrow.paymentWindow !== undefined ? (
            <ConfigRow label="paymentWindow()">
              {formatWindowSeconds(escrow.paymentWindow)}
            </ConfigRow>
          ) : null}
          {escrow.confirmWindow !== undefined ? (
            <ConfigRow label="confirmWindow()">
              {formatWindowSeconds(escrow.confirmWindow)}
            </ConfigRow>
          ) : null}
          {escrow.nextInvoiceId !== undefined ? (
            <ConfigRow label="nextInvoiceId()">
              {escrow.nextInvoiceId.toString()}
            </ConfigRow>
          ) : null}
        </dl>
      ) : null}

      {tokenMismatch ? (
        <p className="notice-warn">
          Escrow <code className="font-mono text-xs">token()</code>{" "}
          {escrow.token ? shortAddress(escrow.token) : ""} does not match configured
          tUSD8 {tusd8.tusd8Address ? shortAddress(tusd8.tusd8Address) : ""}.
        </p>
      ) : null}

      <div className="border-t border-cyan-200/10 pt-4">
        <h3 className="text-sm font-medium text-white">Configured tUSD8</h3>
        {publicConfig.tusd8.status === "invalid" ? (
          <p className="mt-2 text-sm text-rose-400">
            tUSD8 address is invalid: {publicConfig.tusd8.raw}
          </p>
        ) : null}
        {tusd8.tusd8Address ? (
          <dl className="mt-2 grid gap-2 text-sm">
            <ConfigRow label="Address">
              <a
                className="font-mono text-xs underline underline-offset-2"
                href={explorerAddressUrl(tusd8.tusd8Address)}
                rel="noreferrer"
                target="_blank"
              >
                {tusd8.tusd8Address}
              </a>
              {publicConfig.tusd8.status === "ok" &&
              publicConfig.tusd8.source === "default"
                ? " (official default)"
                : null}
            </ConfigRow>
            {tusd8.isLoading ? (
              <p className="text-zinc-500">Loading tUSD8 metadata…</p>
            ) : null}
            {tusd8.isError ? (
              <p className="text-rose-400">
                Failed to read tUSD8: {tusd8.error?.message ?? "unknown error"}
              </p>
            ) : null}
            {tusd8.name !== undefined ? (
              <ConfigRow label="name()">{tusd8.name}</ConfigRow>
            ) : null}
            {tusd8.symbol !== undefined ? (
              <ConfigRow label="symbol()">{tusd8.symbol}</ConfigRow>
            ) : null}
            {tusd8.decimals !== undefined ? (
              <ConfigRow label="decimals()">{String(tusd8.decimals)}</ConfigRow>
            ) : null}
          </dl>
        ) : null}
      </div>
    </section>
  );
}

function ConfigRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:gap-3">
      <dt className="w-40 shrink-0 font-mono text-xs text-zinc-500">{label}</dt>
      <dd className="break-all font-mono text-xs text-cyan-50">
        {children}
      </dd>
    </div>
  );
}
