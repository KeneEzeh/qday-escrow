import { getAddress, isAddress, type Address } from "viem";

export const EXPECTED_AEVUM_CHAIN_ID = 44005;
export const OFFICIAL_AEVUM_RPC = "https://rpc-test.qday.info";
export const OFFICIAL_AEVUM_EXPLORER = "https://explorer-test.qday.info";
/** Official Aevum tUSD8. Used only when the env var is missing, never to replace an invalid value. */
export const OFFICIAL_TUSD8_ADDRESS =
  "0x456569838f1d43009A91ebA4263147Afd7233483" as Address;

export type AddressField =
  | { status: "missing" }
  | { status: "invalid"; raw: string }
  | { status: "ok"; address: Address; source: "env" | "default" };

export type ChainIdField =
  | { status: "missing"; chainId: typeof EXPECTED_AEVUM_CHAIN_ID }
  | { status: "invalid"; raw: string }
  | { status: "ok"; chainId: number };

export type DeployBlockField =
  | { status: "missing" }
  | { status: "invalid"; raw: string }
  | { status: "ok"; block: bigint };

export type UrlField =
  | { status: "missing"; url: string }
  | { status: "invalid"; raw: string }
  | { status: "ok"; url: string };

function parseAddressField(
  value: string | undefined,
  defaultAddress?: Address,
): AddressField {
  if (value === undefined || value.trim() === "") {
    if (defaultAddress) {
      return { status: "ok", address: getAddress(defaultAddress), source: "default" };
    }
    return { status: "missing" };
  }
  const raw = value.trim();
  if (!isAddress(raw, { strict: false })) {
    return { status: "invalid", raw };
  }
  return { status: "ok", address: getAddress(raw), source: "env" };
}

function parseChainIdField(value: string | undefined): ChainIdField {
  if (value === undefined || value.trim() === "") {
    return { status: "missing", chainId: EXPECTED_AEVUM_CHAIN_ID };
  }
  const raw = value.trim();
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || String(parsed) !== raw) {
    return { status: "invalid", raw };
  }
  if (parsed !== EXPECTED_AEVUM_CHAIN_ID) {
    return { status: "invalid", raw };
  }
  return { status: "ok", chainId: parsed };
}

function parseDeployBlockField(value: string | undefined): DeployBlockField {
  if (value === undefined || value.trim() === "") {
    return { status: "missing" };
  }
  const raw = value.trim();
  if (!/^[0-9]+$/.test(raw)) {
    return { status: "invalid", raw };
  }
  try {
    return { status: "ok", block: BigInt(raw) };
  } catch {
    return { status: "invalid", raw };
  }
}

function parseHttpUrlField(
  value: string | undefined,
  fallback: string,
): UrlField {
  if (value === undefined || value.trim() === "") {
    return { status: "missing", url: fallback };
  }
  const raw = value.trim();
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return { status: "invalid", raw };
    }
    return { status: "ok", url: raw };
  } catch {
    return { status: "invalid", raw };
  }
}

const chainId = parseChainIdField(process.env.NEXT_PUBLIC_AEVUM_CHAIN_ID);
const rpc = parseHttpUrlField(process.env.NEXT_PUBLIC_AEVUM_RPC, OFFICIAL_AEVUM_RPC);
const explorer = parseHttpUrlField(
  process.env.NEXT_PUBLIC_AEVUM_EXPLORER,
  OFFICIAL_AEVUM_EXPLORER,
);
const tusd8 = parseAddressField(
  process.env.NEXT_PUBLIC_TUSD8_ADDRESS,
  OFFICIAL_TUSD8_ADDRESS,
);
const escrow = parseAddressField(process.env.NEXT_PUBLIC_ESCROW_ADDRESS);
const deployBlock = parseDeployBlockField(
  process.env.NEXT_PUBLIC_ESCROW_DEPLOY_BLOCK,
);

function collectErrors(): string[] {
  const errors: string[] = [];
  if (chainId.status === "invalid") {
    errors.push(
      `NEXT_PUBLIC_AEVUM_CHAIN_ID must be ${EXPECTED_AEVUM_CHAIN_ID} (got "${chainId.raw}").`,
    );
  }
  if (rpc.status === "invalid") {
    errors.push(`NEXT_PUBLIC_AEVUM_RPC is not a valid http(s) URL: "${rpc.raw}".`);
  }
  if (explorer.status === "invalid") {
    errors.push(
      `NEXT_PUBLIC_AEVUM_EXPLORER is not a valid http(s) URL: "${explorer.raw}".`,
    );
  }
  if (tusd8.status === "invalid") {
    errors.push(
      `NEXT_PUBLIC_TUSD8_ADDRESS is not a valid Ethereum address: "${tusd8.raw}".`,
    );
  }
  if (escrow.status === "invalid") {
    errors.push(
      `NEXT_PUBLIC_ESCROW_ADDRESS is not a valid Ethereum address: "${escrow.raw}".`,
    );
  }
  if (deployBlock.status === "invalid") {
    errors.push(
      `NEXT_PUBLIC_ESCROW_DEPLOY_BLOCK must be a non-negative integer: "${deployBlock.raw}".`,
    );
  }
  return errors;
}

export const publicConfig = {
  chainId,
  rpc,
  explorer,
  tusd8,
  escrow,
  deployBlock,
  errors: collectErrors(),
} as const;

/** Values safe for Wagmi transport. Invalid env is not rewritten into a fake contract address. */
export const networkDefaults = {
  chainId: EXPECTED_AEVUM_CHAIN_ID,
  rpc: rpc.status === "ok" ? rpc.url : OFFICIAL_AEVUM_RPC,
  explorer: explorer.status === "ok" ? explorer.url : OFFICIAL_AEVUM_EXPLORER,
} as const;

export const isEscrowConfigured = publicConfig.escrow.status === "ok";
