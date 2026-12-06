/**
 * Aevum eth_getLogs max range is unverified.
 * Chunks are sequential. Missing deploy block is NOT invented: we only look
 * back LOG_LOOKBACK_WHEN_NO_DEPLOY_BLOCK from head and mark coverage incomplete.
 */
export const LOG_CHUNK_SIZE = BigInt(10_000);
export const LOG_LOOKBACK_WHEN_NO_DEPLOY_BLOCK = BigInt(200_000);
export const INVOICE_READ_BATCH_SIZE = 40;

export type FailedChunk = {
  fromBlock: bigint;
  toBlock: bigint;
  message: string;
};

export type ScanCoverage =
  | { kind: "from_deploy_block"; fromBlock: bigint }
  | { kind: "lookback"; fromBlock: bigint; lookback: bigint };

export function resolveScanRange(input: {
  latestBlock: bigint;
  deployBlock?: bigint;
}): { fromBlock: bigint; toBlock: bigint; coverage: ScanCoverage } {
  const toBlock = input.latestBlock;
  if (input.deployBlock !== undefined) {
    const fromBlock =
      input.deployBlock > toBlock ? toBlock : input.deployBlock;
    return {
      fromBlock,
      toBlock,
      coverage: { kind: "from_deploy_block", fromBlock },
    };
  }
  const fromBlock =
    toBlock > LOG_LOOKBACK_WHEN_NO_DEPLOY_BLOCK
      ? toBlock - LOG_LOOKBACK_WHEN_NO_DEPLOY_BLOCK
      : BigInt(0);
  return {
    fromBlock,
    toBlock,
    coverage: {
      kind: "lookback",
      fromBlock,
      lookback: LOG_LOOKBACK_WHEN_NO_DEPLOY_BLOCK,
    },
  };
}

export function chunkRange(
  fromBlock: bigint,
  toBlock: bigint,
  chunkSize: bigint,
): { fromBlock: bigint; toBlock: bigint }[] {
  if (toBlock < fromBlock) {
    return [];
  }
  const chunks: { fromBlock: bigint; toBlock: bigint }[] = [];
  let start = fromBlock;
  while (start <= toBlock) {
    const end = start + chunkSize - BigInt(1);
    chunks.push({
      fromBlock: start,
      toBlock: end > toBlock ? toBlock : end,
    });
    start = end + BigInt(1);
  }
  return chunks;
}
