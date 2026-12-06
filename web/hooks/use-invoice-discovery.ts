"use client";

import { useQuery } from "@tanstack/react-query";
import { isAddressEqual, type Address } from "viem";
import { usePublicClient } from "wagmi";
import { aevum } from "@/lib/chain";
import { publicConfig } from "@/lib/env";
import { discoverInvoices, type DiscoveryResult } from "@/lib/discover-invoices";
import { useEscrowConfig } from "@/hooks/use-escrow-config";

export function useInvoiceDiscovery(wallet?: Address) {
  const client = usePublicClient({ chainId: aevum.id });
  const escrow = useEscrowConfig();
  const escrowAddress =
    publicConfig.escrow.status === "ok" ? publicConfig.escrow.address : undefined;
  const deployBlock =
    publicConfig.deployBlock.status === "ok"
      ? publicConfig.deployBlock.block
      : undefined;

  const enabled =
    client !== undefined &&
    escrowAddress !== undefined &&
    wallet !== undefined &&
    !escrow.isLoading;

  const query = useQuery({
    queryKey: [
      "invoice-discovery",
      escrowAddress,
      wallet,
      escrow.resolver,
      deployBlock?.toString() ?? "",
    ],
    enabled,
    staleTime: 30_000,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<DiscoveryResult> => {
      if (!client || !escrowAddress || !wallet) {
        throw new Error("Discovery called without client, escrow, or wallet");
      }
      return discoverInvoices({
        client,
        escrow: escrowAddress,
        wallet,
        resolver: escrow.resolver,
        deployBlock,
      });
    },
  });

  const isResolver =
    wallet !== undefined &&
    escrow.resolver !== undefined &&
    isAddressEqual(wallet, escrow.resolver);

  return {
    escrowAddress,
    isResolver,
    data: query.data,
    isLoading: enabled && (query.isLoading || escrow.isLoading),
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
