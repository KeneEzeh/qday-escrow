import { defineChain } from "viem";
import { networkDefaults } from "@/lib/env";

export const aevum = defineChain({
  id: networkDefaults.chainId,
  name: "QDay Aevum",
  nativeCurrency: {
    name: "tQDAY",
    symbol: "tQDAY",
    decimals: 18,
  },
  rpcUrls: {
    default: {
      http: [networkDefaults.rpc],
    },
  },
  blockExplorers: {
    default: {
      name: "QDay Explorer",
      url: networkDefaults.explorer,
    },
  },
  testnet: true,
});
