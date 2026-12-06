"use client";

import { useCallback, useRef, useState } from "react";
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
  acquireSubmissionLock,
  evaluatePay,
  exactApprovalAmount,
  isUnlimitedApproval,
  payBlockerMessage,
  releaseSubmissionLock,
  verifyApprovalReceipt,
  verifyPaymentReceipt,
  type PayPhaseKind,
} from "@/lib/pay-invoice";

export type PayInvoicePhase =
  | { status: "idle" }
  | { status: "approving-signature" }
  | { status: "approving-receipt"; hash: Hash }
  | { status: "approved"; hash: Hash }
  | { status: "paying-signature" }
  | { status: "paying-receipt"; hash: Hash }
  | { status: "paid"; hash: Hash }
  | { status: "unverified"; hash: Hash; message: string }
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
  const inFlight = useRef(false);

  const reset = useCallback(() => {
    setPhase({ status: "idle" });
  }, []);

  const run = useCallback(
    async (stage: "approve" | "pay"): Promise<PayInvoicePhase> => {
      const fail = (next: Extract<PayInvoicePhase, { status: "error" }>) => {
        setPhase(next);
        return next;
      };
      if (!acquireSubmissionLock(inFlight)) {
        return fail({
          status: "error",
          message: "A transaction is already in progress.",
        });
      }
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
        if (input.connected === undefined) {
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
          input.connected,
        );
        const evaluation = evaluatePay({
          connected: input.connected,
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
          setPhase({ status: "approving-signature" });
          hash = await writeContractAsync({
            address: snapshot.tokenAddress,
            abi: erc20Abi,
            functionName: "approve",
            args: [escrowAddress, value],
            chainId: aevum.id,
            account: input.connected,
          });
          setPhase({ status: "approving-receipt", hash });
          const receipt = await publicClient.waitForTransactionReceipt({ hash });
          const allowance = await publicClient.readContract({
            address: snapshot.tokenAddress,
            abi: erc20Abi,
            functionName: "allowance",
            args: [input.connected, escrowAddress],
          });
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
          await input.refetch();
          const next: PayInvoicePhase = {
            status: "approved",
            hash: receipt.transactionHash,
          };
          setPhase(next);
          return next;
        }

        if (!evaluation.canPay) {
          return fail({
            status: "error",
            message: "Approve the exact invoice amount and wait for confirmation before paying.",
          });
        }
        setPhase({ status: "paying-signature" });
        hash = await writeContractAsync({
          address: escrowAddress,
          abi: escrowAbi,
          functionName: "payInvoice",
          args: [input.invoiceId],
          chainId: aevum.id,
          account: input.connected,
        });
        setPhase({ status: "paying-receipt", hash });
        const receipt = await publicClient.waitForTransactionReceipt({ hash });
        const paidInvoice = normalizeInvoice(
          await publicClient.readContract({
            address: escrowAddress,
            abi: escrowAbi,
            functionName: "invoices",
            args: [input.invoiceId],
          }),
        );
        const verified = verifyPaymentReceipt({
          receiptStatus: receipt.status,
          invoiceStatus: paidInvoice?.status,
        });
        await queryClient.invalidateQueries({ queryKey: ["invoice-discovery"] });
        await input.refetch();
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
          setPhase(next);
          return next;
        }
        const next: PayInvoicePhase = {
          status: "paid",
          hash: receipt.transactionHash,
        };
        setPhase(next);
        return next;
      } catch (caught) {
        return fail({
          status: "error",
          message: payInvoiceActionMessage(caught, stage),
          hash,
          stage,
        });
      } finally {
        releaseSubmissionLock(inFlight);
      }
    },
    [
      input.chainId,
      input.connected,
      input.invoiceId,
      input.refetch,
      publicClient,
      queryClient,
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
