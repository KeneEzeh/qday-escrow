import { createConfig, http, injected } from "wagmi";
import { aevum } from "@/lib/chain";
import { networkDefaults } from "@/lib/env";

export const wagmiConfig = createConfig({
  chains: [aevum],
  connectors: [injected()],
  transports: {
    [aevum.id]: http(networkDefaults.rpc),
  },
  ssr: true,
});
