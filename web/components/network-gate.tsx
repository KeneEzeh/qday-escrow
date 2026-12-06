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
    <div className="panel border-amber-300/30">
      <p className="kicker">Course correction</p>
      <h2 className="mt-2 text-lg font-medium text-amber-100">Wrong network</h2>
      <p className="mt-1 text-sm text-amber-100/80">
        This app uses {aevum.name} (chain ID {aevum.id}).
        {chainId !== undefined ? ` Your wallet is on chain ${chainId}.` : ""}
      </p>
      <button
        type="button"
        onClick={() => void switchToAevum()}
        disabled={isSwitching}
        className="btn-primary mt-4"
      >
        {isSwitching ? "Switching…" : `Switch to ${aevum.name}`}
      </button>
      {error ? <p className="mt-2 text-sm text-rose-400">{error}</p> : null}
    </div>
  );
}
