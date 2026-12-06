import { isAddressEqual, type Address, type PublicClient } from "viem";
import { escrowAbi } from "@/lib/escrow-abi";
import {
  type FailedChunk,
  INVOICE_READ_BATCH_SIZE,
  LOG_CHUNK_SIZE,
  chunkRange,
  resolveScanRange,
  type ScanCoverage,
} from "@/lib/log-scan";
import { normalizeInvoice, type InvoiceRecord } from "@/lib/invoice-record";
import { invoiceStatus } from "@/lib/invoice-status";

export type InvoiceSource = "seller" | "buyer" | "disputed";

export type DiscoveredInvoice = {
  id: bigint;
  record: InvoiceRecord;
  sources: InvoiceSource[];
};

export type InvoiceReadFailure = {
  id: bigint;
  message: string;
};

export type DiscoveryResult = {
  invoices: DiscoveredInvoice[];
  readFailures: InvoiceReadFailure[];
  failedChunks: FailedChunk[];
  coverage: ScanCoverage;
  fromBlock: bigint;
  toBlock: bigint;
  complete: boolean;
  incompleteReasons: string[];
};

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return "Unknown RPC error";
}

async function collectCreatedIds(input: {
  client: PublicClient;
  escrow: Address;
  wallet: Address;
  role: "seller" | "buyer";
  chunks: { fromBlock: bigint; toBlock: bigint }[];
}): Promise<{ ids: bigint[]; failedChunks: FailedChunk[] }> {
  const ids: bigint[] = [];
  const failedChunks: FailedChunk[] = [];
  const args =
    input.role === "seller"
      ? { seller: input.wallet }
      : { buyer: input.wallet };

  for (const chunk of input.chunks) {
    try {
      const logs = await input.client.getContractEvents({
        address: input.escrow,
        abi: escrowAbi,
        eventName: "InvoiceCreated",
        args,
        fromBlock: chunk.fromBlock,
        toBlock: chunk.toBlock,
        strict: true,
      });
      for (const log of logs) {
        ids.push(log.args.invoiceId);
      }
    } catch (error) {
      failedChunks.push({
        fromBlock: chunk.fromBlock,
        toBlock: chunk.toBlock,
        message: errorMessage(error),
      });
    }
  }
  return { ids, failedChunks };
}

async function collectDisputedIds(input: {
  client: PublicClient;
  escrow: Address;
  chunks: { fromBlock: bigint; toBlock: bigint }[];
}): Promise<{ ids: bigint[]; failedChunks: FailedChunk[] }> {
  const ids: bigint[] = [];
  const failedChunks: FailedChunk[] = [];
  for (const chunk of input.chunks) {
    try {
      const logs = await input.client.getContractEvents({
        address: input.escrow,
        abi: escrowAbi,
        eventName: "InvoiceDisputed",
        fromBlock: chunk.fromBlock,
        toBlock: chunk.toBlock,
        strict: true,
      });
      for (const log of logs) {
        ids.push(log.args.invoiceId);
      }
    } catch (error) {
      failedChunks.push({
        fromBlock: chunk.fromBlock,
        toBlock: chunk.toBlock,
        message: errorMessage(error),
      });
    }
  }
  return { ids, failedChunks };
}

function uniqueSortedDesc(ids: bigint[]): bigint[] {
  const seen = new Set<string>();
  const unique: bigint[] = [];
  for (const id of ids) {
    const key = id.toString();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    unique.push(id);
  }
  unique.sort((a, b) => (a === b ? 0 : a > b ? -1 : 1));
  return unique;
}

async function readInvoiceBatch(
  client: PublicClient,
  escrow: Address,
  ids: bigint[],
): Promise<{
  records: Map<string, InvoiceRecord>;
  failures: InvoiceReadFailure[];
}> {
  const records = new Map<string, InvoiceRecord>();
  const failures: InvoiceReadFailure[] = [];
  if (ids.length === 0) {
    return { records, failures };
  }

  for (let i = 0; i < ids.length; i += INVOICE_READ_BATCH_SIZE) {
    const batch = ids.slice(i, i + INVOICE_READ_BATCH_SIZE);
    const contracts = batch.map((id) => ({
      address: escrow,
      abi: escrowAbi,
      functionName: "invoices" as const,
      args: [id] as const,
    }));
    try {
      const results = await client.multicall({
        contracts,
        allowFailure: true,
      });
      results.forEach((result, index) => {
        const id = batch[index];
        if (result.status === "success") {
          const record = normalizeInvoice(result.result);
          if (record) {
            records.set(id.toString(), record);
          } else {
            failures.push({
              id,
              message: "Unexpected invoices(id) return shape",
            });
          }
        } else {
          failures.push({ id, message: errorMessage(result.error) });
        }
      });
    } catch (error) {
      for (const id of batch) {
        try {
          const result = await client.readContract({
            address: escrow,
            abi: escrowAbi,
            functionName: "invoices",
            args: [id],
          });
          const record = normalizeInvoice(result);
          if (record) {
            records.set(id.toString(), record);
          } else {
            failures.push({
              id,
              message: "Unexpected invoices(id) return shape",
            });
          }
        } catch (readError) {
          failures.push({
            id,
            message: `${errorMessage(error)}; fallback read failed: ${errorMessage(readError)}`,
          });
        }
      }
    }
  }
  return { records, failures };
}

export async function discoverInvoices(input: {
  client: PublicClient;
  escrow: Address;
  wallet: Address;
  resolver?: Address;
  deployBlock?: bigint;
}): Promise<DiscoveryResult> {
  const latestBlock = await input.client.getBlockNumber();
  const range = resolveScanRange({
    latestBlock,
    deployBlock: input.deployBlock,
  });
  const chunks = chunkRange(range.fromBlock, range.toBlock, LOG_CHUNK_SIZE);

  const sellerLogs = await collectCreatedIds({
    client: input.client,
    escrow: input.escrow,
    wallet: input.wallet,
    role: "seller",
    chunks,
  });
  const buyerLogs = await collectCreatedIds({
    client: input.client,
    escrow: input.escrow,
    wallet: input.wallet,
    role: "buyer",
    chunks,
  });

  const sellerSet = new Set(sellerLogs.ids.map((id) => id.toString()));
  const buyerSet = new Set(buyerLogs.ids.map((id) => id.toString()));

  const isResolver =
    input.resolver !== undefined && isAddressEqual(input.resolver, input.wallet);

  let disputedLogs: { ids: bigint[]; failedChunks: FailedChunk[] } = {
    ids: [],
    failedChunks: [],
  };
  if (isResolver) {
    disputedLogs = await collectDisputedIds({
      client: input.client,
      escrow: input.escrow,
      chunks,
    });
  }

  const partyIds = uniqueSortedDesc([...sellerLogs.ids, ...buyerLogs.ids]);
  const disputedIds = uniqueSortedDesc(disputedLogs.ids);
  const allIds = uniqueSortedDesc([...partyIds, ...disputedIds]);

  const { records, failures } = await readInvoiceBatch(
    input.client,
    input.escrow,
    allIds,
  );

  const invoices: DiscoveredInvoice[] = [];
  for (const id of allIds) {
    const record = records.get(id.toString());
    if (!record) {
      continue;
    }
    const sources: InvoiceSource[] = [];
    const key = id.toString();
    if (sellerSet.has(key)) {
      sources.push("seller");
    }
    if (buyerSet.has(key)) {
      sources.push("buyer");
    }
    if (
      isResolver &&
      disputedIds.some((disputedId) => disputedId === id) &&
      record.status === invoiceStatus.Disputed
    ) {
      sources.push("disputed");
    }
    if (sources.length === 0) {
      continue;
    }
    invoices.push({ id, record, sources });
  }

  const failedChunks = [
    ...sellerLogs.failedChunks,
    ...buyerLogs.failedChunks,
    ...disputedLogs.failedChunks,
  ];
  const incompleteReasons: string[] = [];
  if (range.coverage.kind === "lookback") {
    incompleteReasons.push(
      `NEXT_PUBLIC_ESCROW_DEPLOY_BLOCK is unset. Logs were scanned only for the most recent ${range.coverage.lookback.toString()} blocks (from ${range.fromBlock.toString()} to ${range.toBlock.toString()}). Older invoices are not included.`,
    );
  }
  if (failedChunks.length > 0) {
    incompleteReasons.push(
      `${failedChunks.length} log chunk(s) failed. Matching invoices in those ranges are missing.`,
    );
  }
  if (failures.length > 0) {
    incompleteReasons.push(
      `${failures.length} invoices(id) read(s) failed. Those invoices are listed as read failures, not as complete records.`,
    );
  }

  return {
    invoices,
    readFailures: failures,
    failedChunks,
    coverage: range.coverage,
    fromBlock: range.fromBlock,
    toBlock: range.toBlock,
    complete: incompleteReasons.length === 0,
    incompleteReasons,
  };
}
