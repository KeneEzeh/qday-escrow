import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  encodeAbiParameters,
  getAddress,
  keccak256,
  pad,
  stringToHex,
  toHex,
  UserRejectedRequestError,
  type Address,
  type Hash,
  type Hex,
  type Log,
} from "viem";
import { createInvoiceActionMessage, isUserRejection } from "./errors";
import {
  parseInvoiceCreatedLogs,
  resolveCreatedInvoiceId,
} from "./resolve-invoice-created";

/** Mocked receipt/event tests. No escrow is deployed; these are not live on-chain checks. */

const escrow = getAddress("0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa");
const other = getAddress("0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb");
const seller = getAddress("0x1111111111111111111111111111111111111111");
const buyer = getAddress("0x2222222222222222222222222222222222222222");
const amount = BigInt(1_000_000);
const hash = ("0x" + "11".repeat(32)) as Hash;

const invoiceCreatedTopic = keccak256(
  stringToHex("InvoiceCreated(uint256,address,address,uint256)"),
);

function addressTopic(value: Address): Hex {
  return pad(value, { size: 32 });
}

function uintTopic(value: bigint): Hex {
  return pad(toHex(value), { size: 32 });
}

function createdLog(
  invoiceId: bigint,
  logEscrow = escrow,
  fields: { seller?: Address; buyer?: Address; amount?: bigint } = {},
): Log {
  return {
    address: logEscrow,
    data: encodeAbiParameters([{ type: "uint256" }], [fields.amount ?? amount]),
    topics: [
      invoiceCreatedTopic,
      uintTopic(invoiceId),
      addressTopic(fields.seller ?? seller),
      addressTopic(fields.buyer ?? buyer),
    ],
    blockHash: hash,
    blockNumber: BigInt(1),
    blockTimestamp: undefined,
    logIndex: 0,
    transactionHash: hash,
    transactionIndex: 0,
    removed: false,
  };
}

describe("InvoiceCreated event handling (mocked)", () => {
  it("reads the invoice ID from a matching InvoiceCreated log", () => {
    const events = parseInvoiceCreatedLogs([createdLog(BigInt(7))], escrow);
    assert.equal(events.length, 1);
    assert.equal(events[0]?.invoiceId, BigInt(7));

    const resolved = resolveCreatedInvoiceId({
      receiptStatus: "success",
      hash,
      logs: [createdLog(BigInt(7))],
      escrow,
      seller,
      buyer,
      amount,
    });
    assert.deepEqual(resolved, {
      status: "ok",
      invoiceId: BigInt(7),
      source: "event",
      hash,
    });
  });

  it("ignores InvoiceCreated logs from another address", () => {
    const resolved = resolveCreatedInvoiceId({
      receiptStatus: "success",
      hash,
      logs: [createdLog(BigInt(7), other)],
      escrow,
      seller,
      buyer,
      amount,
    });
    assert.deepEqual(resolved, {
      status: "unverified",
      hash,
      reason: "missing-event",
    });
  });

  it("treats a reverted receipt as reverted even if logs exist", () => {
    const resolved = resolveCreatedInvoiceId({
      receiptStatus: "reverted",
      hash,
      logs: [createdLog(BigInt(7))],
      escrow,
      seller,
      buyer,
      amount,
    });
    assert.deepEqual(resolved, { status: "reverted", hash });
  });

  it("does not use storage or a guessed nextInvoiceId when the event is missing", () => {
    const resolved = resolveCreatedInvoiceId({
      receiptStatus: "success",
      hash,
      logs: [],
      escrow,
      seller,
      buyer,
      amount,
    });
    assert.deepEqual(resolved, {
      status: "unverified",
      hash,
      reason: "missing-event",
    });
    assert.notEqual(resolved.status, "reverted");
    assert.equal("invoiceId" in resolved, false);
  });

  it("does not treat a mismatched InvoiceCreated as this transaction's invoice", () => {
    const resolved = resolveCreatedInvoiceId({
      receiptStatus: "success",
      hash,
      logs: [
        createdLog(BigInt(9), escrow, {
          buyer: getAddress("0x3333333333333333333333333333333333333333"),
        }),
      ],
      escrow,
      seller,
      buyer,
      amount,
    });
    assert.deepEqual(resolved, {
      status: "unverified",
      hash,
      reason: "missing-event",
    });
  });

  it("reports an ambiguous result when matching events disagree on invoice ID", () => {
    const resolved = resolveCreatedInvoiceId({
      receiptStatus: "success",
      hash,
      logs: [createdLog(BigInt(3)), createdLog(BigInt(4))],
      escrow,
      seller,
      buyer,
      amount,
    });
    assert.deepEqual(resolved, {
      status: "unverified",
      hash,
      reason: "ambiguous",
    });
    assert.notEqual(resolved.status, "reverted");
    assert.equal("invoiceId" in resolved, false);
  });

  it("accepts duplicate matching logs that share one invoice ID", () => {
    const resolved = resolveCreatedInvoiceId({
      receiptStatus: "success",
      hash,
      logs: [createdLog(BigInt(3)), createdLog(BigInt(3))],
      escrow,
      seller,
      buyer,
      amount,
    });
    assert.deepEqual(resolved, {
      status: "ok",
      invoiceId: BigInt(3),
      source: "event",
      hash,
    });
  });
});

describe("transaction failure handling (mocked)", () => {
  it("maps wallet rejection without treating it as success", () => {
    const error = new UserRejectedRequestError(new Error("denied"));
    assert.equal(isUserRejection(error), true);
    assert.equal(createInvoiceActionMessage(error), "Request rejected in the wallet.");
  });

  it("maps a generic submission error", () => {
    assert.equal(createInvoiceActionMessage(new Error("RPC failed")), "RPC failed");
  });
});
