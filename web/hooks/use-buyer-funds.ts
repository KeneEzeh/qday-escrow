"use client";

import { useReadContracts } from "wagmi";
import type { Address } from "viem";
import { aevum } from "@/lib/chain";
import { erc20Abi } from "@/lib/erc20-abi";

export function useBuyerFunds(input: {
  tokenAddress?: Address;
  buyer?: Address;
  escrowAddress?: Address;
  enabled: boolean;
}) {
  const ready =
    input.enabled &&
    input.tokenAddress !== undefined &&
    input.buyer !== undefined &&
    input.escrowAddress !== undefined;

  const query = useReadContracts({
    allowFailure: false,
    contracts: ready
      ? [
          {
            address: input.tokenAddress,
            abi: erc20Abi,
            functionName: "balanceOf",
            args: [input.buyer as Address],
            chainId: aevum.id,
          },
          {
            address: input.tokenAddress,
            abi: erc20Abi,
            functionName: "allowance",
            args: [input.buyer as Address, input.escrowAddress as Address],
            chainId: aevum.id,
          },
        ]
      : [],
    query: { enabled: ready },
  });

  return {
    balance: ready ? (query.data?.[0] as bigint | undefined) : undefined,
    allowance: ready ? (query.data?.[1] as bigint | undefined) : undefined,
    isLoading: ready && query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
