"use client";

import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { usePublicClient, useWriteContract } from "wagmi";
import type { Address, Hash } from "viem";
import { aevum } from "@/lib/chain";
import { escrowAbi } from "@/lib/escrow-abi";
import { publicConfig } from "@/lib/env";
import { createInvoiceActionMessage } from "@/lib/errors";
import {
  resolveCreatedInvoiceId,
  unverifiedInvoiceMessage,
} from "@/lib/resolve-invoice-created";
import { useEscrowConfig } from "@/hooks/use-escrow-config";

export type CreateInvoicePhase =
  | { status: "idle" }
  | { status: "awaiting-signature" }
  | { status: "pending-receipt"; hash: Hash }
  | { status: "success"; hash: Hash; invoiceId: bigint; source: "event" }
  | {
      status: "unverified";
      hash: Hash;
      reason: "missing-event" | "ambiguous";
      message: string;
    }
  | { status: "error"; message: string; hash?: Hash };

export function useCreateInvoice(seller: Address | undefined) {
  const queryClient = useQueryClient();
  const escrow = useEscrowConfig();
  const publicClient = usePublicClient({ chainId: aevum.id });
  const { writeContractAsync } = useWriteContract();
  const [phase, setPhase] = useState<CreateInvoicePhase>({ status: "idle" });

  const reset = useCallback(() => {
    setPhase({ status: "idle" });
  }, []);

  const createInvoice = useCallback(
    async (input: { buyer: Address; amount: bigint }): Promise<CreateInvoicePhase> => {
      const fail = (next: Extract<CreateInvoicePhase, { status: "error" }>) => {
        setPhase(next);
        return next;
      };
      const escrowAddress = escrow.escrowAddress;
      if (publicConfig.escrow.status !== "ok" || escrowAddress === undefined) {
        return fail({
          status: "error",
          message:
            publicConfig.escrow.status === "invalid"
              ? "Escrow address is invalid and will not be used."
              : "Escrow is not deployed. Invoice creation is disabled.",
        });
      }
      if (seller === undefined) {
        return fail({
          status: "error",
          message: "Connect a wallet to create an invoice.",
        });
      }
      if (!publicClient) {
        return fail({
          status: "error",
          message: "Aevum RPC client is unavailable.",
        });
      }

      setPhase({ status: "awaiting-signature" });
      let hash: Hash | undefined;
      try {
        hash = await writeContractAsync({
          address: escrowAddress,
          abi: escrowAbi,
          functionName: "createInvoice",
          args: [input.buyer, input.amount],
          chainId: aevum.id,
          account: seller,
        });
        setPhase({ status: "pending-receipt", hash });
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        const resolved = resolveCreatedInvoiceId({
          receiptStatus: receipt.status,
          hash: receipt.transactionHash,
          logs: receipt.logs,
          escrow: escrowAddress,
          seller,
          buyer: input.buyer,
          amount: input.amount,
        });
        if (resolved.status === "reverted") {
          return fail({
            status: "error",
            message: "The transaction reverted on-chain. No invoice was created.",
            hash: resolved.hash,
          });
        }
        await queryClient.invalidateQueries({ queryKey: ["invoice-discovery"] });
        if (resolved.status === "unverified") {
          const next: CreateInvoicePhase = {
            status: "unverified",
            hash: resolved.hash,
            reason: resolved.reason,
            message: unverifiedInvoiceMessage(resolved.reason),
          };
          setPhase(next);
          return next;
        }
        const next: CreateInvoicePhase = {
          status: "success",
          hash: resolved.hash,
          invoiceId: resolved.invoiceId,
          source: "event",
        };
        setPhase(next);
        return next;
      } catch (caught) {
        return fail({
          status: "error",
          message: createInvoiceActionMessage(caught),
          hash,
        });
      }
    },
    [escrow.escrowAddress, publicClient, queryClient, seller, writeContractAsync],
  );

  return { phase, createInvoice, reset, escrowAddress: escrow.escrowAddress };
}
