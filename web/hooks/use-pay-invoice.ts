"use client";

import { useCallback, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { usePublicClient, useWriteContract } from "wagmi";
import type { Address, Hash, PublicClient } from "viem";
import { aevum } from "@/lib/chain";
import { erc20Abi } from "@/lib/erc20-abi";
import { escrowAbi } from "@/lib/escrow-abi";
import { publicConfig } from "@/lib/env";
import { payInvoiceActionMessage } from "@/lib/errors";
import { normalizeInvoice } from "@/lib/invoice-record";
import {
  evaluatePay,
  exactApprovalAmount,
  isUnlimitedApproval,
  payBlockerMessage,
  verifyApprovalReceipt,
  verifyPaymentReceipt,
  type PayPhaseKind,
} from "@/lib/pay-invoice";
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

export type PayInvoicePhase =
  | { status: "idle" }
  | { status: "approving-signature" }
  | { status: "approving-receipt"; hash: Hash }
  | { status: "approved"; hash: Hash }
  | { status: "paying-signature" }
  | { status: "paying-receipt"; hash: Hash }
  | { status: "paid"; hash: Hash }
  | { status: "unverified"; hash: Hash; message: string }
  | { status: "unattributed"; hash: Hash; message: string }
  | { status: "status-unavailable"; hash: Hash; message: string }
  | { status: "error"; message: string; hash?: Hash; stage?: "approve" | "pay" };

async function readPaySnapshot(
  client: PublicClient,
  escrowAddress: Address,
  invoiceId: bigint,
  connected: Address,
) {
  const [invoiceData, tokenAddress, paymentWindow, resolver, block] = await Promise.all([
    client.readContract({
      address: escrowAddress,
      abi: escrowAbi,
      functionName: "invoices",
      args: [invoiceId],
    }),
    client.readContract({
      address: escrowAddress,
      abi: escrowAbi,
      functionName: "token",
    }),
    client.readContract({
      address: escrowAddress,
      abi: escrowAbi,
      functionName: "paymentWindow",
    }),
    client.readContract({
      address: escrowAddress,
      abi: escrowAbi,
      functionName: "resolver",
    }),
    client.getBlock(),
  ]);
  const invoice = normalizeInvoice(invoiceData);
  const balance =
    invoice !== undefined
      ? await client.readContract({
          address: tokenAddress,
          abi: erc20Abi,
          functionName: "balanceOf",
          args: [connected],
        })
      : undefined;
  const allowance =
    invoice !== undefined
      ? await client.readContract({
          address: tokenAddress,
          abi: erc20Abi,
          functionName: "allowance",
          args: [connected, escrowAddress],
        })
      : undefined;
  return {
    invoice,
    tokenAddress,
    paymentWindow,
    resolver,
    timestamp: block.timestamp,
    balance,
    allowance,
  };
}

export function usePayInvoice(input: {
  invoiceId: bigint | undefined;
  connected?: Address;
  chainId?: number;
  refetch: () => Promise<unknown>;
}) {
  const queryClient = useQueryClient();
  const publicClient = usePublicClient({ chainId: aevum.id });
  const { writeContractAsync } = useWriteContract();
  const [phase, setPhase] = useState<PayInvoicePhase>({ status: "idle" });
  const session = useWriteSession(input.connected, input.chainId, () => {
    setPhase({ status: "idle" });
  });

  const reset = useCallback(() => {
    setPhase({ status: "idle" });
  }, []);

  const run = useCallback(
    async (stage: "approve" | "pay"): Promise<PayInvoicePhase> => {
      const started = beginWrite(session, {
        account: input.connected,
        chainId: input.chainId,
      });
      if (!started.ok) {
        const next: PayInvoicePhase = {
          status: "error",
          message: "A transaction is already in progress.",
        };
        if (shouldShowDuplicateSubmit(started)) {
          setPhase(next);
        }
        return next;
      }
      const fail = (next: Extract<PayInvoicePhase, { status: "error" }>) => {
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
            message: payBlockerMessage(
              publicConfig.escrow.status === "invalid" ? "escrow-invalid" : "escrow-missing",
            ),
          });
        }
        if (input.invoiceId === undefined) {
          return fail({ status: "error", message: "Invoice ID is invalid." });
        }
        if (actor === undefined) {
          return fail({
            status: "error",
            message: payBlockerMessage("wallet-disconnected"),
          });
        }
        if (!publicClient) {
          return fail({
            status: "error",
            message: "Aevum RPC client is unavailable.",
          });
        }

        const snapshot = await readPaySnapshot(
          publicClient,
          escrowAddress,
          input.invoiceId,
          actor,
        );
        const evaluation = evaluatePay({
          connected: actor,
          chainId: input.chainId,
          expectedChainId: aevum.id,
          escrowStatus: publicConfig.escrow.status,
          tokenAddress: snapshot.tokenAddress,
          invoice: snapshot.invoice,
          resolver: snapshot.resolver,
          paymentWindow: snapshot.paymentWindow,
          timestamp: snapshot.timestamp,
          balance: snapshot.balance,
          allowance: snapshot.allowance,
        });
        if (evaluation.blocker) {
          return fail({
            status: "error",
            message: payBlockerMessage(evaluation.blocker),
          });
        }
        if (snapshot.invoice === undefined || snapshot.allowance === undefined) {
          return fail({
            status: "error",
            message: payBlockerMessage("funds-unavailable"),
          });
        }
        const amount = snapshot.invoice.amount;

        if (stage === "approve") {
          if (!evaluation.canApprove) {
            return fail({
              status: "error",
              message: "Token allowance already covers this invoice. Confirm payment separately.",
            });
          }
          const value = exactApprovalAmount(amount);
          if (isUnlimitedApproval(value)) {
            return fail({
              status: "error",
              message: "Unlimited token approval is not permitted.",
            });
          }
          if (isCurrentWrite(session, started.generation)) {
            setPhase({ status: "approving-signature" });
          }
          hash = await writeContractAsync({
            address: snapshot.tokenAddress,
            abi: erc20Abi,
            functionName: "approve",
            args: [escrowAddress, value],
            chainId: aevum.id,
            account: actor,
          });
          if (isCurrentWrite(session, started.generation)) {
            setPhase({ status: "approving-receipt", hash });
          }
          const receipt = await publicClient.waitForTransactionReceipt({ hash });
          if (!receiptSenderMatches(receipt.from, actor)) {
            const next: PayInvoicePhase = {
              status: "unattributed",
              hash: receipt.transactionHash,
              message: `${senderMismatchMessage(receipt.from)} Payment was not sent.`,
            };
            if (isCurrentWrite(session, started.generation)) {
              setPhase(next);
            }
            return next;
          }
          let allowance: bigint;
          try {
            allowance = await publicClient.readContract({
              address: snapshot.tokenAddress,
              abi: erc20Abi,
              functionName: "allowance",
              args: [actor, escrowAddress],
            });
          } catch {
            const next: PayInvoicePhase = {
              status: "status-unavailable",
              hash: receipt.transactionHash,
              message:
                "Approval was confirmed, but allowance could not be re-read. Payment was not sent.",
            };
            if (isCurrentWrite(session, started.generation)) {
              setPhase(next);
            }
            return next;
          }
          const verified = verifyApprovalReceipt({
            receiptStatus: receipt.status,
            allowance,
            amount,
          });
          if (verified.status === "reverted") {
            return fail({
              status: "error",
              message: "The approval transaction reverted on-chain. Payment was not sent.",
              hash: receipt.transactionHash,
              stage: "approve",
            });
          }
          if (verified.status === "insufficient-allowance") {
            return fail({
              status: "error",
              message:
                "Approval confirmed, but allowance is still below the invoice amount. Payment was not sent.",
              hash: receipt.transactionHash,
              stage: "approve",
            });
          }
          if (
            shouldInvalidateDiscovery({
              receiptStatus: receipt.status,
              senderMatched: true,
            }) &&
            isCurrentWrite(session, started.generation)
          ) {
            await input.refetch();
          }
          const next: PayInvoicePhase = {
            status: "approved",
            hash: receipt.transactionHash,
          };
          if (isCurrentWrite(session, started.generation)) {
            setPhase(next);
          }
          return next;
        }

        if (!evaluation.canPay) {
          return fail({
            status: "error",
            message: "Approve the exact invoice amount and wait for confirmation before paying.",
          });
        }
        if (isCurrentWrite(session, started.generation)) {
          setPhase({ status: "paying-signature" });
        }
        hash = await writeContractAsync({
          address: escrowAddress,
          abi: escrowAbi,
          functionName: "payInvoice",
          args: [input.invoiceId],
          chainId: aevum.id,
          account: actor,
        });
        if (isCurrentWrite(session, started.generation)) {
          setPhase({ status: "paying-receipt", hash });
        }
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        if (!receiptSenderMatches(receipt.from, actor)) {
          const next: PayInvoicePhase = {
            status: "unattributed",
            hash: receipt.transactionHash,
            message: senderMismatchMessage(receipt.from),
          };
          if (isCurrentWrite(session, started.generation)) {
            setPhase(next);
          }
          return next;
        }
        let paidStatus: number | undefined;
        let readFailed = false;
        try {
          paidStatus = normalizeInvoice(
            await publicClient.readContract({
              address: escrowAddress,
              abi: escrowAbi,
              functionName: "invoices",
              args: [input.invoiceId],
            }),
          )?.status;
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
        if (receipt.status !== "success") {
          return fail({
            status: "error",
            message: "The payment transaction reverted on-chain.",
            hash: receipt.transactionHash,
            stage: "pay",
          });
        }
        if (readFailed) {
          const next: PayInvoicePhase = {
            status: "status-unavailable",
            hash: receipt.transactionHash,
            message:
              "The payment transaction was confirmed, but invoice status could not be re-read.",
          };
          if (isCurrentWrite(session, started.generation)) {
            setPhase(next);
          }
          return next;
        }
        const verified = verifyPaymentReceipt({
          receiptStatus: receipt.status,
          invoiceStatus: paidStatus,
        });
        if (verified.status === "reverted") {
          return fail({
            status: "error",
            message: "The payment transaction reverted on-chain.",
            hash: receipt.transactionHash,
            stage: "pay",
          });
        }
        if (verified.status === "unverified") {
          const next: PayInvoicePhase = {
            status: "unverified",
            hash: receipt.transactionHash,
            message:
              "The payment transaction was confirmed, but on-chain invoice status is not Paid.",
          };
          if (isCurrentWrite(session, started.generation)) {
            setPhase(next);
          }
          return next;
        }
        const next: PayInvoicePhase = {
          status: "paid",
          hash: receipt.transactionHash,
        };
        if (isCurrentWrite(session, started.generation)) {
          setPhase(next);
        }
        return next;
      } catch (caught) {
        return fail({
          status: "error",
          message: payInvoiceActionMessage(caught, stage),
          hash,
          stage,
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

  const approve = useCallback(() => run("approve"), [run]);
  const pay = useCallback(() => run("pay"), [run]);

  return {
    phase,
    approve,
    pay,
    reset,
    phaseKind: phase.status as PayPhaseKind,
  };
}
