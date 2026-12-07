"use client";

import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { usePublicClient, useWriteContract } from "wagmi";
import type { Address, Hash, PublicClient } from "viem";
import { aevum } from "@/lib/chain";
import { escrowAbi } from "@/lib/escrow-abi";
import { publicConfig } from "@/lib/env";
import { lifecycleActionMessage } from "@/lib/errors";
import {
  evaluateLifecycleAction,
  expectedStatusAfter,
  lifecycleBlockerMessage,
  verifyLifecycleReceipt,
  type LifecycleAction,
  type LifecyclePhaseKind,
} from "@/lib/invoice-lifecycle";
import { normalizeInvoice } from "@/lib/invoice-record";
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

export type LifecyclePhase =
  | { status: "idle" }
  | { status: "awaiting-signature"; action: LifecycleAction }
  | { status: "pending-receipt"; action: LifecycleAction; hash: Hash }
  | { status: "success"; action: LifecycleAction; hash: Hash }
  | { status: "unverified"; action: LifecycleAction; hash: Hash; message: string }
  | { status: "unattributed"; action: LifecycleAction; hash: Hash; message: string }
  | { status: "status-unavailable"; action: LifecycleAction; hash: Hash; message: string }
  | { status: "error"; message: string; hash?: Hash; action?: LifecycleAction };

async function readSnapshot(
  client: PublicClient,
  escrowAddress: Address,
  invoiceId: bigint,
) {
  const [invoiceData, paymentWindow, confirmWindow, resolver, block] = await Promise.all([
    client.readContract({
      address: escrowAddress,
      abi: escrowAbi,
      functionName: "invoices",
      args: [invoiceId],
    }),
    client.readContract({
      address: escrowAddress,
      abi: escrowAbi,
      functionName: "paymentWindow",
    }),
    client.readContract({
      address: escrowAddress,
      abi: escrowAbi,
      functionName: "confirmWindow",
    }),
    client.readContract({
      address: escrowAddress,
      abi: escrowAbi,
      functionName: "resolver",
    }),
    client.getBlock(),
  ]);
  return {
    invoice: normalizeInvoice(invoiceData),
    paymentWindow,
    confirmWindow,
    resolver,
    timestamp: block.timestamp,
  };
}

export function useInvoiceLifecycle(input: {
  invoiceId: bigint | undefined;
  connected?: Address;
  chainId?: number;
  refetch: () => Promise<unknown>;
}) {
  const queryClient = useQueryClient();
  const publicClient = usePublicClient({ chainId: aevum.id });
  const { writeContractAsync } = useWriteContract();
  const [phase, setPhase] = useState<LifecyclePhase>({ status: "idle" });
  const session = useWriteSession(input.connected, input.chainId, () => {
    setPhase({ status: "idle" });
  });

  const reset = useCallback(() => {
    setPhase({ status: "idle" });
  }, []);

  const submit = useCallback(
    async (action: LifecycleAction): Promise<LifecyclePhase> => {
      const started = beginWrite(session, {
        account: input.connected,
        chainId: input.chainId,
      });
      if (!started.ok) {
        const next: LifecyclePhase = {
          status: "error",
          message: "A transaction is already in progress.",
          action,
        };
        if (shouldShowDuplicateSubmit(started)) {
          setPhase(next);
        }
        return next;
      }
      const fail = (next: Extract<LifecyclePhase, { status: "error" }>) => {
        if (isCurrentWrite(session, started.generation)) {
          setPhase(next);
        }
        return next;
      };
      const actor = input.connected;
      let hash: Hash | undefined;
      try {
        const escrowAddress =
          publicConfig.escrow.status === "ok" ? publicConfig.escrow.address : undefined;
        if (publicConfig.escrow.status !== "ok" || escrowAddress === undefined) {
          return fail({
            status: "error",
            message: lifecycleBlockerMessage(
              publicConfig.escrow.status === "invalid" ? "escrow-invalid" : "escrow-missing",
            ),
            action,
          });
        }
        if (input.invoiceId === undefined) {
          return fail({ status: "error", message: "Invoice ID is invalid.", action });
        }
        if (actor === undefined) {
          return fail({
            status: "error",
            message: lifecycleBlockerMessage("wallet-disconnected"),
            action,
          });
        }
        if (!publicClient) {
          return fail({
            status: "error",
            message: "Aevum RPC client is unavailable.",
            action,
          });
        }

        const snapshot = await readSnapshot(publicClient, escrowAddress, input.invoiceId);
        const evaluation = evaluateLifecycleAction(action, {
          connected: actor,
          chainId: input.chainId,
          expectedChainId: aevum.id,
          escrowStatus: publicConfig.escrow.status,
          invoice: snapshot.invoice,
          resolver: snapshot.resolver,
          paymentWindow: snapshot.paymentWindow,
          confirmWindow: snapshot.confirmWindow,
          timestamp: snapshot.timestamp,
        });
        if (!evaluation.ok) {
          return fail({
            status: "error",
            message: lifecycleBlockerMessage(evaluation.blocker),
            action,
          });
        }

        if (isCurrentWrite(session, started.generation)) {
          setPhase({ status: "awaiting-signature", action });
        }
        hash = await writeContractAsync({
          address: escrowAddress,
          abi: escrowAbi,
          functionName: action,
          args: [input.invoiceId],
          chainId: aevum.id,
          account: actor,
        });
        if (isCurrentWrite(session, started.generation)) {
          setPhase({ status: "pending-receipt", action, hash });
        }
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        if (!receiptSenderMatches(receipt.from, actor)) {
          const next: LifecyclePhase = {
            status: "unattributed",
            action,
            hash: receipt.transactionHash,
            message: senderMismatchMessage(receipt.from),
          };
          if (isCurrentWrite(session, started.generation)) {
            setPhase(next);
          }
          return next;
        }

        let readStatus: number | undefined;
        let readFailed = false;
        try {
          const paidInvoice = normalizeInvoice(
            await publicClient.readContract({
              address: escrowAddress,
              abi: escrowAbi,
              functionName: "invoices",
              args: [input.invoiceId],
            }),
          );
          readStatus = paidInvoice?.status;
        } catch {
          readFailed = true;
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
          if (isCurrentWrite(session, started.generation)) {
            await input.refetch();
          }
        }

        const verified = verifyLifecycleReceipt({
          receiptStatus: receipt.status,
          expectedStatus: expectedStatusAfter[action],
          readStatus,
          readFailed,
        });
        if (verified.status === "reverted") {
          return fail({
            status: "error",
            message: "The transaction reverted on-chain.",
            hash: receipt.transactionHash,
            action,
          });
        }
        if (verified.status === "status-unavailable") {
          const next: LifecyclePhase = {
            status: "status-unavailable",
            action,
            hash: receipt.transactionHash,
            message:
              "The transaction was confirmed, but the invoice status could not be re-read from the contract.",
          };
          if (isCurrentWrite(session, started.generation)) {
            setPhase(next);
          }
          return next;
        }
        if (verified.status === "unverified") {
          const next: LifecyclePhase = {
            status: "unverified",
            action,
            hash: receipt.transactionHash,
            message:
              "The transaction was confirmed, but the on-chain invoice status did not match the expected result.",
          };
          if (isCurrentWrite(session, started.generation)) {
            setPhase(next);
          }
          return next;
        }
        const next: LifecyclePhase = {
          status: "success",
          action,
          hash: receipt.transactionHash,
        };
        if (isCurrentWrite(session, started.generation)) {
          setPhase(next);
        }
        return next;
      } catch (caught) {
        return fail({
          status: "error",
          message: lifecycleActionMessage(caught, action),
          hash,
          action,
        });
      } finally {
        finishWrite(session);
      }
    },
    [
      input.chainId,
      input.connected,
      input.invoiceId,
      input.refetch,
      publicClient,
      queryClient,
      session,
      writeContractAsync,
    ],
  );

  return {
    phase,
    submit,
    reset,
    phaseKind: phase.status as LifecyclePhaseKind,
  };
}
