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
import { useTokenMetadata } from "@/hooks/use-token-metadata";
import { useWriteSession } from "@/hooks/use-write-session";
import {
  beginWrite,
  discoveryInvalidationKey,
  finishWrite,
  isCurrentWrite,
  receiptSenderMatches,
  senderMismatchMessage,
  shouldInvalidateDiscovery,
  shouldShowDuplicateSubmit,
} from "@/lib/write-session";
import {
  createInvoiceBlocker,
  createInvoiceBlockerMessage,
} from "@/lib/validate-create-invoice";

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
  | { status: "unattributed"; hash: Hash; message: string }
  | { status: "error"; message: string; hash?: Hash };

export function useCreateInvoice(
  seller: Address | undefined,
  chainId: number | undefined,
) {
  const queryClient = useQueryClient();
  const escrow = useEscrowConfig();
  const token = useTokenMetadata(escrow.token);
  const publicClient = usePublicClient({ chainId: aevum.id });
  const { writeContractAsync } = useWriteContract();
  const [phase, setPhase] = useState<CreateInvoicePhase>({ status: "idle" });
  const session = useWriteSession(seller, chainId, () => {
    setPhase({ status: "idle" });
  });

  const reset = useCallback(() => {
    setPhase({ status: "idle" });
  }, []);

  const createInvoice = useCallback(
    async (input: { buyer: Address; amount: bigint }): Promise<CreateInvoicePhase> => {
      const started = beginWrite(session, { account: seller, chainId });
      if (!started.ok) {
        const next: CreateInvoicePhase = {
          status: "error",
          message: "A transaction is already in progress.",
        };
        if (shouldShowDuplicateSubmit(started)) {
          setPhase(next);
        }
        return next;
      }
      const fail = (next: Extract<CreateInvoicePhase, { status: "error" }>) => {
        if (isCurrentWrite(session, started.generation)) {
          setPhase(next);
        }
        return next;
      };
      const actor = seller;
      let hash: Hash | undefined;
      try {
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
        if (actor === undefined) {
          return fail({
            status: "error",
            message: "Connect a wallet to create an invoice.",
          });
        }
        const blocker = createInvoiceBlocker({
          seller: actor,
          chainId,
          expectedChainId: aevum.id,
          escrowStatus: publicConfig.escrow.status,
          decimals: token.decimals,
          resolver: escrow.resolver,
        });
        if (blocker !== null) {
          return fail({
            status: "error",
            message: createInvoiceBlockerMessage(blocker),
          });
        }
        if (!publicClient) {
          return fail({
            status: "error",
            message: "Aevum RPC client is unavailable.",
          });
        }

        if (isCurrentWrite(session, started.generation)) {
          setPhase({ status: "awaiting-signature" });
        }
        hash = await writeContractAsync({
          address: escrowAddress,
          abi: escrowAbi,
          functionName: "createInvoice",
          args: [input.buyer, input.amount],
          chainId: aevum.id,
          account: actor,
        });
        if (isCurrentWrite(session, started.generation)) {
          setPhase({ status: "pending-receipt", hash });
        }
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        if (!receiptSenderMatches(receipt.from, actor)) {
          const next: CreateInvoicePhase = {
            status: "unattributed",
            hash: receipt.transactionHash,
            message: senderMismatchMessage(receipt.from),
          };
          if (isCurrentWrite(session, started.generation)) {
            setPhase(next);
          }
          return next;
        }
        const resolved = resolveCreatedInvoiceId({
          receiptStatus: receipt.status,
          hash: receipt.transactionHash,
          logs: receipt.logs,
          escrow: escrowAddress,
          seller: actor,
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
        if (
          shouldInvalidateDiscovery({
            receiptStatus: receipt.status,
            senderMatched: true,
          })
        ) {
          await queryClient.invalidateQueries({
            queryKey: discoveryInvalidationKey(escrowAddress, actor),
          });
        }
        if (resolved.status === "unverified") {
          const next: CreateInvoicePhase = {
            status: "unverified",
            hash: resolved.hash,
            reason: resolved.reason,
            message: unverifiedInvoiceMessage(resolved.reason),
          };
          if (isCurrentWrite(session, started.generation)) {
            setPhase(next);
          }
          return next;
        }
        const next: CreateInvoicePhase = {
          status: "success",
          hash: resolved.hash,
          invoiceId: resolved.invoiceId,
          source: "event",
        };
        if (isCurrentWrite(session, started.generation)) {
          setPhase(next);
        }
        return next;
      } catch (caught) {
        return fail({
          status: "error",
          message: createInvoiceActionMessage(caught),
          hash,
        });
      } finally {
        finishWrite(session);
      }
    },
    [
      chainId,
      escrow.escrowAddress,
      escrow.resolver,
      publicClient,
      queryClient,
      seller,
      session,
      token.decimals,
      writeContractAsync,
    ],
  );

  return { phase, createInvoice, reset, escrowAddress: escrow.escrowAddress };
}
