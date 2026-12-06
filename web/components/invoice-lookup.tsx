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
    <section className="rounded-lg border border-zinc-200 p-6 dark:border-zinc-800">
      <h2 className="text-lg font-medium">Look up invoice by ID</h2>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        Invoice discovery is not implemented. Enter an ID to read that invoice
        from the escrow contract. No sample IDs are provided.
      </p>
      <form onSubmit={onSubmit} className="mt-4 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-zinc-500">Invoice ID</span>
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
            className="w-40 rounded-md border border-zinc-300 bg-transparent px-3 py-2 font-mono text-sm dark:border-zinc-600"
          />
        </label>
        <button
          type="submit"
          className="rounded-md bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
        >
          View invoice
        </button>
      </form>
      {error ? <p className="mt-2 text-sm text-red-600">{error}</p> : null}
    </section>
  );
}
