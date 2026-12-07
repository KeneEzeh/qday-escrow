import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, zeroAddress } from "viem";
import {
  createInvoiceBlocker,
  parseCreateInvoiceFields,
  validateBuyerAddress,
} from "./validate-create-invoice";

/** Mocked unit tests. Escrow is not deployed; no live chain calls. */

const seller = getAddress("0x1111111111111111111111111111111111111111");
const buyer = getAddress("0x2222222222222222222222222222222222222222");
const resolver = getAddress("0x3333333333333333333333333333333333333333");

describe("validateBuyerAddress (mocked)", () => {
  it("checksums a valid buyer that is not the seller", () => {
    const result = validateBuyerAddress(buyer.toLowerCase(), seller);
    assert.deepEqual(result, { status: "ok", address: buyer });
  });

  it("rejects empty, malformed, and zero addresses", () => {
    const empty = validateBuyerAddress("", seller);
    assert.equal(empty.status, "invalid");
    if (empty.status === "invalid") {
      assert.equal(empty.reason, "empty");
    }
    const malformed = validateBuyerAddress("not-an-address", seller);
    assert.equal(malformed.status, "invalid");
    if (malformed.status === "invalid") {
      assert.equal(malformed.reason, "malformed");
    }
    const zero = validateBuyerAddress(zeroAddress, seller);
    assert.equal(zero.status, "invalid");
    if (zero.status === "invalid") {
      assert.equal(zero.reason, "zero");
    }
  });

  it("rejects the connected seller's own address", () => {
    const result = validateBuyerAddress(seller, seller);
    assert.equal(result.status, "invalid");
    if (result.status === "invalid") {
      assert.equal(result.reason, "self");
    }
  });

  it("rejects the resolver", () => {
    const result = validateBuyerAddress(resolver, seller, resolver);
    assert.equal(result.status, "invalid");
    if (result.status === "invalid") {
      assert.equal(result.reason, "resolver");
    }
  });
});

describe("createInvoiceBlocker (mocked)", () => {
  const base = {
    seller,
    chainId: 44005,
    expectedChainId: 44005,
    escrowStatus: "ok" as const,
    decimals: 6,
    resolver,
  };

  it("blocks missing escrow configuration", () => {
    assert.equal(createInvoiceBlocker({ ...base, escrowStatus: "missing" }), "escrow-missing");
    assert.equal(createInvoiceBlocker({ ...base, escrowStatus: "invalid" }), "escrow-invalid");
  });

  it("blocks the wrong chain and does not allow a substitute chain", () => {
    assert.equal(createInvoiceBlocker({ ...base, chainId: 1 }), "wrong-chain");
    assert.equal(createInvoiceBlocker({ ...base, chainId: undefined }), "wrong-chain");
  });

  it("blocks a disconnected wallet", () => {
    assert.equal(createInvoiceBlocker({ ...base, seller: undefined }), "wallet-disconnected");
  });

  it("allows a connected Aevum seller when escrow and decimals are present", () => {
    assert.equal(createInvoiceBlocker(base), null);
  });

  it("blocks the on-chain resolver from creating an invoice", () => {
    assert.equal(createInvoiceBlocker({ ...base, seller: resolver }), "seller-is-resolver");
  });

  it("blocks when token decimals have not loaded", () => {
    assert.equal(createInvoiceBlocker({ ...base, decimals: undefined }), "token-decimals-unavailable");
  });
});

describe("parseCreateInvoiceFields (mocked)", () => {
  it("is ready only when buyer and amount are both valid", () => {
    const ready = parseCreateInvoiceFields({
      buyerRaw: buyer,
      amountRaw: "2",
      seller,
      decimals: 6,
    });
    assert.equal(ready.ready, true);
    if (ready.amount.status === "ok") {
      assert.equal(ready.amount.amount, BigInt(2_000_000));
    }

    const self = parseCreateInvoiceFields({
      buyerRaw: seller,
      amountRaw: "2",
      seller,
      decimals: 6,
    });
    assert.equal(self.ready, false);
    assert.match(self.messages.buyer ?? "", /own address/i);
  });
});
