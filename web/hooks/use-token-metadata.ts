"use client";

import { useReadContracts } from "wagmi";
import type { Address } from "viem";
import { aevum } from "@/lib/chain";
import { erc20Abi } from "@/lib/erc20-abi";

export function useTokenMetadata(tokenAddress: Address | undefined) {
  const query = useReadContracts({
    allowFailure: false,
    contracts: tokenAddress
      ? [
          {
            address: tokenAddress,
            abi: erc20Abi,
            functionName: "name",
            chainId: aevum.id,
          },
          {
            address: tokenAddress,
            abi: erc20Abi,
            functionName: "symbol",
            chainId: aevum.id,
          },
          {
            address: tokenAddress,
            abi: erc20Abi,
            functionName: "decimals",
            chainId: aevum.id,
          },
        ]
      : [],
    query: {
      enabled: tokenAddress !== undefined,
    },
  });

  return {
    tokenAddress,
    isLoading: tokenAddress !== undefined && query.isLoading,
    isError: query.isError,
    error: query.error,
    name: query.data?.[0] as string | undefined,
    symbol: query.data?.[1] as string | undefined,
    decimals: query.data?.[2] as number | undefined,
  };
}
