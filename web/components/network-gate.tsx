"use client";

import { aevum } from "@/lib/chain";
import { useAevumNetwork } from "@/hooks/use-aevum-network";

export function NetworkGate() {
  const { chainId, isWrongNetwork, isSwitching, error, switchToAevum } =
    useAevumNetwork();

  if (!isWrongNetwork) {
    return null;
  }

  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 dark:border-amber-700 dark:bg-amber-950/40">
      <h2 className="text-sm font-semibold text-amber-950 dark:text-amber-100">
        Wrong network
      </h2>
      <p className="mt-1 text-sm text-amber-900 dark:text-amber-200">
        This app uses {aevum.name} (chain ID {aevum.id}).
        {chainId !== undefined ? ` Your wallet is on chain ${chainId}.` : ""}
      </p>
      <button
        type="button"
        onClick={() => void switchToAevum()}
        disabled={isSwitching}
        className="mt-3 rounded-md bg-amber-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-amber-800 disabled:opacity-50 dark:bg-amber-200 dark:text-amber-950"
      >
        {isSwitching ? "Switching…" : `Switch to ${aevum.name}`}
      </button>
      {error ? <p className="mt-2 text-sm text-red-600">{error}</p> : null}
    </div>
  );
}
