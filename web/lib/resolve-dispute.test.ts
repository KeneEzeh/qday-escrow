import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, UserRejectedRequestError } from "viem";
import { isUserRejection } from "./errors";
import type { InvoiceRecord } from "./invoice-record";
import { invoiceStatus } from "./invoice-status";
import { acquireSubmissionLock, releaseSubmissionLock } from "./pay-invoice";
import {
  evaluateResolveDispute,
  evaluateResolverAuthorization,
  expectedStatusAfterResolve,
  filterDisputedInvoices,
  isResolveBusy,
  releaseToSellerArg,
  verifyResolveReceipt,
} from "./resolve-dispute";

/** Mocked unit tests. Escrow is not deployed; these are not live chain calls. */

const resolver = getAddress("0x4444444444444444444444444444444444444444");
const seller = getAddress("0x1111111111111111111111111111111111111111");
const buyer = getAddress("0x2222222222222222222222222222222222222222");
const other = getAddress("0x3333333333333333333333333333333333333333");

function invoice(status: number): InvoiceRecord {
  return {
    seller,
    buyer,
    amount: BigInt(1_000_000),
    status,
    createdAt: BigInt(1),
    paidAt: BigInt(2),
  };
}

const authorized = {
  connected: resolver,
  chainId: 44005,
  expectedChainId: 44005,
  escrowStatus: "ok" as const,
  onChainResolver: resolver,
};

describe("resolver authorization (mocked)", () => {
  it("authorizes only the connected wallet that matches on-chain resolver()", () => {
    assert.deepEqual(evaluateResolverAuthorization(authorized), { ok: true });
  });

  it("rejects a non-resolver, including buyer and seller", () => {
    assert.equal(
      evaluateResolverAuthorization({ ...authorized, connected: seller }).ok,
      false,
    );
    assert.equal(
      evaluateResolverAuthorization({ ...authorized, connected: buyer }).ok,
      false,
    );
    assert.equal(
      evaluateResolverAuthorization({ ...authorized, connected: other }).ok,
      false,
    );
    const blocked = evaluateResolverAuthorization({
      ...authorized,
      connected: other,
    });
    assert.equal(blocked.ok, false);
    if (!blocked.ok) {
      assert.equal(blocked.blocker, "not-resolver");
    }
  });

  it("blocks the wrong network and missing escrow", () => {
    const wrongChain = evaluateResolverAuthorization({
      ...authorized,
      chainId: 1,
    });
    const missing = evaluateResolverAuthorization({
      ...authorized,
      escrowStatus: "missing",
    });
    assert.equal(wrongChain.ok, false);
    assert.equal(missing.ok, false);
    if (!wrongChain.ok) {
      assert.equal(wrongChain.blocker, "wrong-chain");
    }
    if (!missing.ok) {
      assert.equal(missing.blocker, "escrow-missing");
    }
  });

  it("does not treat a missing on-chain resolver() as authorized", () => {
    const pending = evaluateResolverAuthorization({
      ...authorized,
      onChainResolver: undefined,
    });
    assert.equal(pending.ok, false);
    if (!pending.ok) {
      assert.equal(pending.blocker, "resolver-unavailable");
    }
  });
});

describe("disputed-only eligibility (mocked)", () => {
  it("allows resolveDispute only while status is Disputed", () => {
    const ok = evaluateResolveDispute({
      ...authorized,
      invoice: invoice(invoiceStatus.Disputed),
    });
    assert.equal(ok.ok, true);

    const paid = evaluateResolveDispute({
      ...authorized,
      invoice: invoice(invoiceStatus.Paid),
    });
    assert.equal(paid.ok, false);
    if (!paid.ok) {
      assert.equal(paid.blocker, "not-disputed");
    }
  });

  it("filters discovery rows to current Disputed status only", () => {
    const rows = [
      {
        id: BigInt(1),
        record: invoice(invoiceStatus.Disputed),
        sources: ["disputed"],
      },
      {
        id: BigInt(2),
        record: invoice(invoiceStatus.Released),
        sources: ["disputed"],
      },
      {
        id: BigInt(3),
        record: invoice(invoiceStatus.Paid),
        sources: ["seller"],
      },
    ];
    const disputed = filterDisputedInvoices(rows);
    assert.equal(disputed.length, 1);
    assert.equal(disputed[0]?.id, BigInt(1));
  });
});

describe("resolution outcomes (mocked)", () => {
  it("maps seller-release to resolveDispute(id, true) and Released", () => {
    assert.equal(releaseToSellerArg("release-to-seller"), true);
    assert.equal(
      expectedStatusAfterResolve("release-to-seller"),
      invoiceStatus.Released,
    );
  });

  it("maps buyer-refund to resolveDispute(id, false) and Refunded", () => {
    assert.equal(releaseToSellerArg("refund-buyer"), false);
    assert.equal(expectedStatusAfterResolve("refund-buyer"), invoiceStatus.Refunded);
  });
});

describe("receipt verification (mocked)", () => {
  it("requires a successful receipt and expected resulting status", () => {
    assert.deepEqual(
      verifyResolveReceipt({
        receiptStatus: "success",
        expectedStatus: invoiceStatus.Released,
        readStatus: invoiceStatus.Released,
      }),
      { status: "ok" },
    );
    assert.deepEqual(
      verifyResolveReceipt({
        receiptStatus: "success",
        expectedStatus: invoiceStatus.Refunded,
        readStatus: invoiceStatus.Refunded,
      }),
      { status: "ok" },
    );
  });

  it("treats a reverted receipt as failure", () => {
    assert.deepEqual(
      verifyResolveReceipt({
        receiptStatus: "reverted",
        expectedStatus: invoiceStatus.Released,
        readStatus: invoiceStatus.Released,
      }),
      { status: "reverted" },
    );
  });

  it("distinguishes a confirmed receipt from an unavailable status read", () => {
    assert.deepEqual(
      verifyResolveReceipt({
        receiptStatus: "success",
        expectedStatus: invoiceStatus.Refunded,
        readFailed: true,
      }),
      { status: "status-unavailable" },
    );
  });
});

describe("duplicate submission prevention (mocked)", () => {
  it("rejects a second action while one is in flight", () => {
    const lock = { current: false };
    assert.equal(acquireSubmissionLock(lock), true);
    assert.equal(acquireSubmissionLock(lock), false);
    releaseSubmissionLock(lock);
    assert.equal(isResolveBusy("awaiting-signature"), true);
    assert.equal(isResolveBusy("idle"), false);
  });

  it("maps wallet rejection", () => {
    const error = new UserRejectedRequestError(new Error("denied"));
    assert.equal(isUserRejection(error), true);
  });
});
