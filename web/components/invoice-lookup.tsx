"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useState } from "react";
import { parseInvoiceId } from "@/lib/invoice-id";

export function InvoiceLookup() {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = parseInvoiceId(value);
    if (parsed.status === "invalid") {
      setError("Enter a positive integer invoice ID.");
      return;
    }
    setError(null);
    router.push(`/invoices/${parsed.id.toString()}`);
  }

  return (
    <section className="panel">
      <p className="kicker">Nav chart</p>
      <h2 className="mt-2 text-xl font-medium text-white">Look up invoice by ID</h2>
      <p className="mt-1 text-sm leading-relaxed text-zinc-400">
        Enter a positive integer ID to read that invoice from the escrow
        contract. Connected wallets also see discovered invoices on the
        dashboard. No sample IDs are provided.
      </p>
      <form onSubmit={onSubmit} className="mt-5 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1.5 text-sm">
          <span className="font-mono text-[11px] uppercase tracking-wider text-zinc-500">
            Invoice ID
          </span>
          <input
            type="text"
            inputMode="numeric"
            autoComplete="off"
            value={value}
            onChange={(event) => {
              setValue(event.target.value);
              setError(null);
            }}
            placeholder="e.g. 1"
            className="field w-44"
          />
        </label>
        <button type="submit" className="btn-primary">
          View invoice
        </button>
      </form>
      {error ? (
        <p className="mt-3 text-sm text-rose-400" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}
