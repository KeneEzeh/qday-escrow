function parseChainId(value: string | undefined, fallback: number): number {
  if (!value || value.trim() === "") {
    return fallback;
  }
  const parsed = Number.parseInt(value, 10);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid NEXT_PUBLIC_AEVUM_CHAIN_ID: ${value}`);
  }
  return parsed;
}

function parseOptionalAddress(
  value: string | undefined,
): `0x${string}` | undefined {
  if (!value || value.trim() === "") {
    return undefined;
  }
  if (!/^0x[a-fA-F0-9]{40}$/.test(value)) {
    throw new Error(`Invalid address: ${value}`);
  }
  return value as `0x${string}`;
}

function parseOptionalBlock(
  value: string | undefined,
): bigint | undefined {
  if (!value || value.trim() === "") {
    return undefined;
  }
  try {
    return BigInt(value);
  } catch {
    throw new Error(`Invalid NEXT_PUBLIC_ESCROW_DEPLOY_BLOCK: ${value}`);
  }
}

/** Public Aevum defaults. Escrow address is never defaulted. */
export const publicEnv = {
  chainId: parseChainId(process.env.NEXT_PUBLIC_AEVUM_CHAIN_ID, 44005),
  rpc:
    process.env.NEXT_PUBLIC_AEVUM_RPC ?? "https://rpc-test.qday.info",
  explorer:
    process.env.NEXT_PUBLIC_AEVUM_EXPLORER ??
    "https://explorer-test.qday.info",
  tusd8Address: parseOptionalAddress(process.env.NEXT_PUBLIC_TUSD8_ADDRESS),
  escrowAddress: parseOptionalAddress(process.env.NEXT_PUBLIC_ESCROW_ADDRESS),
  escrowDeployBlock: parseOptionalBlock(
    process.env.NEXT_PUBLIC_ESCROW_DEPLOY_BLOCK,
  ),
} as const;

export const isEscrowConfigured = publicEnv.escrowAddress !== undefined;
