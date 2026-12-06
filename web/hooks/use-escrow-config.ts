"use client";

import { useReadContracts } from "wagmi";
import { aevum } from "@/lib/chain";
import { escrowAbi } from "@/lib/escrow-abi";
import { isEscrowConfigured, publicConfig } from "@/lib/env";
import type { Address } from "viem";

export function useEscrowConfig() {
  const escrowAddress =
    publicConfig.escrow.status === "ok" ? publicConfig.escrow.address : undefined;

  const query = useReadContracts({
    allowFailure: false,
    contracts: escrowAddress
      ? [
          {
            address: escrowAddress,
            abi: escrowAbi,
            functionName: "token",
            chainId: aevum.id,
          },
          {
            address: escrowAddress,
            abi: escrowAbi,
            functionName: "resolver",
            chainId: aevum.id,
          },
          {
            address: escrowAddress,
            abi: escrowAbi,
            functionName: "paymentWindow",
            chainId: aevum.id,
          },
          {
            address: escrowAddress,
            abi: escrowAbi,
            functionName: "confirmWindow",
            chainId: aevum.id,
          },
          {
            address: escrowAddress,
            abi: escrowAbi,
            functionName: "nextInvoiceId",
            chainId: aevum.id,
          },
        ]
      : [],
    query: {
      enabled: escrowAddress !== undefined,
    },
  });

  const token = query.data?.[0] as Address | undefined;
  const resolver = query.data?.[1] as Address | undefined;
  const paymentWindow = query.data?.[2] as bigint | undefined;
  const confirmWindow = query.data?.[3] as bigint | undefined;
  const nextInvoiceId = query.data?.[4] as bigint | undefined;

  return {
    escrowAddress,
    isConfigured: isEscrowConfigured,
    isLoading: escrowAddress !== undefined && query.isLoading,
    isError: query.isError,
    error: query.error,
    token,
    resolver,
    paymentWindow,
    confirmWindow,
    nextInvoiceId,
  };
}
