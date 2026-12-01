import { defineChain } from "viem";
import { publicEnv } from "@/lib/env";

export const aevum = defineChain({
  id: publicEnv.chainId,
  name: "QDay Aevum",
  nativeCurrency: {
    name: "tQDAY",
    symbol: "tQDAY",
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: [publicEnv.rpc],
    },
  },
  blockExplorers: {
    default: {
      name: "QDay Explorer",
      url: publicEnv.explorer,
    },
  },
  testnet: true,
});
