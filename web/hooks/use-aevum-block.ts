"use client";

import { useBlock } from "wagmi";
import { aevum } from "@/lib/chain";

export function useAevumBlock() {
  const query = useBlock({
    chainId: aevum.id,
    watch: true,
  });

  return {
    timestamp: query.data?.timestamp,
    number: query.data?.number,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
  };
}
