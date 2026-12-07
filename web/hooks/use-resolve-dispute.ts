"use client";

import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { usePublicClient, useWriteContract } from "wagmi";
import type { Address, Hash, PublicClient } from "viem";
import { aevum } from "@/lib/chain";
import { escrowAbi } from "@/lib/escrow-abi";
import { publicConfig } from "@/lib/env";
import { resolveDisputeActionMessage } from "@/lib/errors";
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
import {
  evaluateResolveDispute,
  expectedStatusAfterResolve,
  releaseToSellerArg,
  resolveBlockerMessage,
  verifyResolveReceipt,
  type ResolveOutcome,
  type ResolvePhaseKind,
} from "@/lib/resolve-dispute";

export type ResolveDisputePhase =
  | { status: "idle" }
  | { status: "awaiting-signature"; outcome: ResolveOutcome }
  | { status: "pending-receipt"; outcome: ResolveOutcome; hash: Hash }
  | { status: "success"; outcome: ResolveOutcome; hash: Hash }
  | { status: "unverified"; outcome: ResolveOutcome; hash: Hash; message: string }
  | { status: "unattributed"; outcome: ResolveOutcome; hash: Hash; message: string }
  | {
      status: "status-unavailable";
      outcome: ResolveOutcome;
      hash: Hash;
      message: string;
    }
  | { status: "error"; message: string; hash?: Hash; outcome?: ResolveOutcome };

async function readSnapshot(
  client: PublicClient,
  escrowAddress: Address,
  invoiceId: bigint,
) {
  const [invoiceData, resolver] = await Promise.all([
    client.readContract({
      address: escrowAddress,
      abi: escrowAbi,
      functionName: "invoices",
      args: [invoiceId],
    }),
    client.readContract({
      address: escrowAddress,
      abi: escrowAbi,
      functionName: "resolver",
    }),
  ]);
  return {
    invoice: normalizeInvoice(invoiceData),
    onChainResolver: resolver,
  };
}

export function useResolveDispute(input: {
  invoiceId: bigint | undefined;
  connected?: Address;
  chainId?: number;
  refetch: () => Promise<unknown>;
}) {
  const queryClient = useQueryClient();
  const publicClient = usePublicClient({ chainId: aevum.id });
  const { writeContractAsync } = useWriteContract();
  const [phase, setPhase] = useState<ResolveDisputePhase>({ status: "idle" });
  const session = useWriteSession(input.connected, input.chainId, () => {
    setPhase({ status: "idle" });
  });

  const reset = useCallback(() => {
    setPhase({ status: "idle" });
  }, []);

  const resolve = useCallback(
    async (outcome: ResolveOutcome): Promise<ResolveDisputePhase> => {
      const started = beginWrite(session, {
        account: input.connected,
        chainId: input.chainId,
      });
      if (!started.ok) {
        const next: ResolveDisputePhase = {
          status: "error",
          message: "A transaction is already in progress.",
          outcome,
        };
        if (shouldShowDuplicateSubmit(started)) {
          setPhase(next);
        }
        return next;
      }
      const fail = (next: Extract<ResolveDisputePhase, { status: "error" }>) => {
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
            message: resolveBlockerMessage(
              publicConfig.escrow.status === "invalid" ? "escrow-invalid" : "escrow-missing",
            ),
            outcome,
          });
        }
        if (input.invoiceId === undefined) {
          return fail({ status: "error", message: "Invoice ID is invalid.", outcome });
        }
        if (actor === undefined) {
          return fail({
            status: "error",
            message: resolveBlockerMessage("wallet-disconnected"),
            outcome,
          });
        }
        if (!publicClient) {
          return fail({
            status: "error",
            message: "Aevum RPC client is unavailable.",
            outcome,
          });
        }

        const snapshot = await readSnapshot(publicClient, escrowAddress, input.invoiceId);
        const evaluation = evaluateResolveDispute({
          connected: actor,
          chainId: input.chainId,
          expectedChainId: aevum.id,
          escrowStatus: publicConfig.escrow.status,
          onChainResolver: snapshot.onChainResolver,
          invoice: snapshot.invoice,
        });
        if (!evaluation.ok) {
          return fail({
            status: "error",
            message: resolveBlockerMessage(evaluation.blocker),
            outcome,
          });
        }

        const releaseToSeller = releaseToSellerArg(outcome);
        if (isCurrentWrite(session, started.generation)) {
          setPhase({ status: "awaiting-signature", outcome });
        }
        hash = await writeContractAsync({
          address: escrowAddress,
          abi: escrowAbi,
          functionName: "resolveDispute",
          args: [input.invoiceId, releaseToSeller],
          chainId: aevum.id,
          account: actor,
        });
        if (isCurrentWrite(session, started.generation)) {
          setPhase({ status: "pending-receipt", outcome, hash });
        }
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        if (!receiptSenderMatches(receipt.from, actor)) {
          const next: ResolveDisputePhase = {
            status: "unattributed",
            outcome,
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
          const after = normalizeInvoice(
            await publicClient.readContract({
              address: escrowAddress,
              abi: escrowAbi,
              functionName: "invoices",
              args: [input.invoiceId],
            }),
          );
          readStatus = after?.status;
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

        const verified = verifyResolveReceipt({
          receiptStatus: receipt.status,
          expectedStatus: expectedStatusAfterResolve(outcome),
          readStatus,
          readFailed,
        });
        if (verified.status === "reverted") {
          return fail({
            status: "error",
            message: "The transaction reverted on-chain.",
            hash: receipt.transactionHash,
            outcome,
          });
        }
        if (verified.status === "status-unavailable") {
          const next: ResolveDisputePhase = {
            status: "status-unavailable",
            outcome,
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
          const next: ResolveDisputePhase = {
            status: "unverified",
            outcome,
            hash: receipt.transactionHash,
            message:
              "The transaction was confirmed, but the on-chain invoice status did not match the expected result.",
          };
          if (isCurrentWrite(session, started.generation)) {
            setPhase(next);
          }
          return next;
        }
        const next: ResolveDisputePhase = {
          status: "success",
          outcome,
          hash: receipt.transactionHash,
        };
        if (isCurrentWrite(session, started.generation)) {
          setPhase(next);
        }
        return next;
      } catch (caught) {
        return fail({
          status: "error",
          message: resolveDisputeActionMessage(caught),
          hash,
          outcome,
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
    resolve,
    reset,
    phaseKind: phase.status as ResolvePhaseKind,
  };
}
