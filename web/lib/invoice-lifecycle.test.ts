import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, UserRejectedRequestError } from "viem";
import { isUserRejection, lifecycleActionMessage } from "./errors";
import type { InvoiceRecord } from "./invoice-record";
import { invoiceStatus } from "./invoice-status";
import {
  availableLifecycleActions,
  evaluateLifecycleAction,
  expectedStatusAfter,
  isLifecycleBusy,
  verifyLifecycleReceipt,
} from "./invoice-lifecycle";
import { acquireSubmissionLock, releaseSubmissionLock } from "./pay-invoice";

/** Mocked unit tests. Escrow is not deployed; these are not live chain calls. */

const seller = getAddress("0x1111111111111111111111111111111111111111");
const buyer = getAddress("0x2222222222222222222222222222222222222222");
const other = getAddress("0x3333333333333333333333333333333333333333");
const resolver = getAddress("0x4444444444444444444444444444444444444444");
const paymentWindow = BigInt(100);
const confirmWindow = BigInt(50);
const createdAt = BigInt(1_000);
const paidAt = BigInt(1_010);

function record(status: number): InvoiceRecord {
  return {
    seller,
    buyer,
    amount: BigInt(1_000_000),
    status,
    createdAt,
    paidAt: status === invoiceStatus.Created ? BigInt(0) : paidAt,
  };
}

const base = {
  chainId: 44005,
  expectedChainId: 44005,
  escrowStatus: "ok" as const,
  resolver,
  paymentWindow,
  confirmWindow,
};

describe("buyer confirmation (mocked)", () => {
  it("allows the buyer to confirm delivery while Paid with no time gate", () => {
    const before = evaluateLifecycleAction("confirmDelivery", {
      ...base,
      connected: buyer,
      invoice: record(invoiceStatus.Paid),
      timestamp: paidAt,
    });
    const afterDeadline = evaluateLifecycleAction("confirmDelivery", {
      ...base,
      connected: buyer,
      invoice: record(invoiceStatus.Paid),
      timestamp: paidAt + confirmWindow + BigInt(1),
    });
    assert.equal(before.ok, true);
    assert.equal(afterDeadline.ok, true);
    assert.equal(expectedStatusAfter.confirmDelivery, invoiceStatus.Released);
  });
});

describe("seller refund eligibility before deadline (mocked)", () => {
  it("allows refund when timestamp is strictly before paidAt + confirmWindow", () => {
    const open = evaluateLifecycleAction("refundBySeller", {
      ...base,
      connected: seller,
      invoice: record(invoiceStatus.Paid),
      timestamp: paidAt + confirmWindow - BigInt(1),
    });
    assert.equal(open.ok, true);
  });

  it("rejects refund at the confirmation deadline boundary", () => {
    const atDeadline = evaluateLifecycleAction("refundBySeller", {
      ...base,
      connected: seller,
      invoice: record(invoiceStatus.Paid),
      timestamp: paidAt + confirmWindow,
    });
    assert.equal(atDeadline.ok, false);
    if (!atDeadline.ok) {
      assert.equal(atDeadline.blocker, "confirm-window-closed");
    }
  });
});

describe("seller claim release at/after deadline (mocked)", () => {
  it("rejects claim while timestamp is strictly before paidAt + confirmWindow", () => {
    const early = evaluateLifecycleAction("claimRelease", {
      ...base,
      connected: seller,
      invoice: record(invoiceStatus.Paid),
      timestamp: paidAt + confirmWindow - BigInt(1),
    });
    assert.equal(early.ok, false);
    if (!early.ok) {
      assert.equal(early.blocker, "confirm-window-open");
    }
  });

  it("allows claim at and after paidAt + confirmWindow", () => {
    const atDeadline = evaluateLifecycleAction("claimRelease", {
      ...base,
      connected: seller,
      invoice: record(invoiceStatus.Paid),
      timestamp: paidAt + confirmWindow,
    });
    const after = evaluateLifecycleAction("claimRelease", {
      ...base,
      connected: seller,
      invoice: record(invoiceStatus.Paid),
      timestamp: paidAt + confirmWindow + BigInt(1),
    });
    assert.equal(atDeadline.ok, true);
    assert.equal(after.ok, true);
  });
});

describe("buyer and seller dispute eligibility (mocked)", () => {
  it("allows buyer and seller before the confirmation deadline", () => {
    const input = {
      ...base,
      invoice: record(invoiceStatus.Paid),
      timestamp: paidAt + confirmWindow - BigInt(1),
    };
    assert.equal(evaluateLifecycleAction("raiseDispute", { ...input, connected: buyer }).ok, true);
    assert.equal(evaluateLifecycleAction("raiseDispute", { ...input, connected: seller }).ok, true);
  });

  it("rejects dispute at the confirmation deadline", () => {
    const closed = evaluateLifecycleAction("raiseDispute", {
      ...base,
      connected: buyer,
      invoice: record(invoiceStatus.Paid),
      timestamp: paidAt + confirmWindow,
    });
    assert.equal(closed.ok, false);
    if (!closed.ok) {
      assert.equal(closed.blocker, "confirm-window-closed");
    }
  });
});

describe("unrelated-wallet rejection (mocked)", () => {
  it("rejects confirmation, refund, claim, and dispute from an unrelated wallet", () => {
    const paid = {
      ...base,
      connected: other,
      invoice: record(invoiceStatus.Paid),
      timestamp: paidAt + BigInt(1),
    };
    assert.equal(evaluateLifecycleAction("confirmDelivery", paid).ok, false);
    assert.equal(evaluateLifecycleAction("refundBySeller", paid).ok, false);
    assert.equal(evaluateLifecycleAction("claimRelease", paid).ok, false);
    assert.equal(evaluateLifecycleAction("raiseDispute", paid).ok, false);
  });
});

describe("invoice expiration at/after payment deadline (mocked)", () => {
  it("rejects expire while the payment window is open", () => {
    const open = evaluateLifecycleAction("expireInvoice", {
      ...base,
      connected: other,
      invoice: record(invoiceStatus.Created),
      timestamp: createdAt + paymentWindow - BigInt(1),
    });
    assert.equal(open.ok, false);
    if (!open.ok) {
      assert.equal(open.blocker, "payment-window-open");
    }
  });

  it("allows any connected wallet to expire at and after createdAt + paymentWindow", () => {
    const atDeadline = evaluateLifecycleAction("expireInvoice", {
      ...base,
      connected: other,
      invoice: record(invoiceStatus.Created),
      timestamp: createdAt + paymentWindow,
    });
    const after = evaluateLifecycleAction("expireInvoice", {
      ...base,
      connected: buyer,
      invoice: record(invoiceStatus.Created),
      timestamp: createdAt + paymentWindow + BigInt(1),
    });
    assert.equal(atDeadline.ok, true);
    assert.equal(after.ok, true);
  });
});

describe("wrong network and missing escrow (mocked)", () => {
  it("blocks lifecycle actions on the wrong chain or without escrow", () => {
    const sample = {
      ...base,
      connected: buyer,
      invoice: record(invoiceStatus.Paid),
      timestamp: paidAt,
    };
    const wrongChain = evaluateLifecycleAction("confirmDelivery", {
      ...sample,
      chainId: 1,
    });
    const missing = evaluateLifecycleAction("confirmDelivery", {
      ...sample,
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
});

describe("receipt verification (mocked)", () => {
  it("requires a successful receipt and matching post-receipt status", () => {
    assert.deepEqual(
      verifyLifecycleReceipt({
        receiptStatus: "success",
        expectedStatus: invoiceStatus.Released,
        readStatus: invoiceStatus.Released,
      }),
      { status: "ok" },
    );
  });

  it("treats a reverted receipt as failure", () => {
    assert.deepEqual(
      verifyLifecycleReceipt({
        receiptStatus: "reverted",
        expectedStatus: invoiceStatus.Released,
        readStatus: invoiceStatus.Released,
      }),
      { status: "reverted" },
    );
  });

  it("does not claim success when the post-receipt status does not match", () => {
    assert.deepEqual(
      verifyLifecycleReceipt({
        receiptStatus: "success",
        expectedStatus: invoiceStatus.Released,
        readStatus: invoiceStatus.Paid,
      }),
      { status: "unverified" },
    );
  });

  it("distinguishes a confirmed receipt from an unavailable status read", () => {
    assert.deepEqual(
      verifyLifecycleReceipt({
        receiptStatus: "success",
        expectedStatus: invoiceStatus.Expired,
        readFailed: true,
      }),
      { status: "status-unavailable" },
    );
  });
});

describe("available actions and duplicate submission (mocked)", () => {
  it("lists only actions that match the connected wallet and state", () => {
    const buyerPaid = availableLifecycleActions({
      ...base,
      connected: buyer,
      invoice: record(invoiceStatus.Paid),
      timestamp: paidAt + BigInt(1),
    });
    assert.deepEqual(buyerPaid, ["confirmDelivery", "raiseDispute"]);

    const sellerAfter = availableLifecycleActions({
      ...base,
      connected: seller,
      invoice: record(invoiceStatus.Paid),
      timestamp: paidAt + confirmWindow,
    });
    assert.deepEqual(sellerAfter, ["claimRelease"]);
  });

  it("prevents a second submission while one is in flight", () => {
    const lock = { current: false };
    assert.equal(acquireSubmissionLock(lock), true);
    assert.equal(acquireSubmissionLock(lock), false);
    releaseSubmissionLock(lock);
    assert.equal(isLifecycleBusy("awaiting-signature"), true);
    assert.equal(isLifecycleBusy("pending-receipt"), true);
    assert.equal(isLifecycleBusy("idle"), false);
  });

  it("maps wallet rejection", () => {
    const error = new UserRejectedRequestError(new Error("denied"));
    assert.equal(isUserRejection(error), true);
    assert.equal(
      lifecycleActionMessage(error, "raiseDispute"),
      "Request rejected in the wallet.",
    );
  });
});
