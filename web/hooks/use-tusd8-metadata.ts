"use client";

import { useReadContracts } from "wagmi";
import { aevum } from "@/lib/chain";
import { erc20Abi } from "@/lib/erc20-abi";
import { publicConfig } from "@/lib/env";

export function useTusd8Metadata() {
  const tusd8Address =
    publicConfig.tusd8.status === "ok" ? publicConfig.tusd8.address : undefined;

  const query = useReadContracts({
    allowFailure: false,
    contracts: tusd8Address
      ? [
          {
            address: tusd8Address,
            abi: erc20Abi,
            functionName: "name",
            chainId: aevum.id,
          },
          {
            address: tusd8Address,
            abi: erc20Abi,
            functionName: "symbol",
            chainId: aevum.id,
          },
          {
            address: tusd8Address,
            abi: erc20Abi,
            functionName: "decimals",
            chainId: aevum.id,
          },
        ]
      : [],
    query: {
      enabled: tusd8Address !== undefined,
    },
  });

  return {
    tusd8Address,
    isConfigured: tusd8Address !== undefined,
    isLoading: tusd8Address !== undefined && query.isLoading,
    isError: query.isError,
    error: query.error,
    name: query.data?.[0] as string | undefined,
    symbol: query.data?.[1] as string | undefined,
    decimals: query.data?.[2] as number | undefined,
  };
}
