"use client";

import { useReadContract } from "wagmi";
import { aevum } from "@/lib/chain";
import { escrowAbi } from "@/lib/escrow-abi";
import { publicConfig } from "@/lib/env";
import { normalizeInvoice } from "@/lib/invoice-record";

export type { InvoiceRecord } from "@/lib/invoice-record";
export { normalizeInvoice } from "@/lib/invoice-record";

export function useInvoice(invoiceId: bigint | undefined) {
  const escrowAddress =
    publicConfig.escrow.status === "ok" ? publicConfig.escrow.address : undefined;
  const enabled = escrowAddress !== undefined && invoiceId !== undefined;

  const query = useReadContract({
    address: escrowAddress,
    abi: escrowAbi,
    functionName: "invoices",
    args: invoiceId !== undefined ? [invoiceId] : undefined,
    chainId: aevum.id,
    query: { enabled },
  });

  return {
    escrowAddress,
    invoice: normalizeInvoice(query.data),
    isLoading: enabled && query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
