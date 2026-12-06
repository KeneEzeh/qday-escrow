import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, UserRejectedRequestError } from "viem";
import { payInvoiceActionMessage, isUserRejection } from "./errors";
import { invoiceStatus } from "./invoice-status";
import type { InvoiceRecord } from "./invoice-record";
import {
  acquireSubmissionLock,
  allowanceCovers,
  approvalRequired,
  evaluatePay,
  exactApprovalAmount,
  isPayBusy,
  isUnlimitedApproval,
  releaseSubmissionLock,
  verifyApprovalReceipt,
  verifyPaymentReceipt,
} from "./pay-invoice";

/** Mocked unit tests. Escrow is not deployed; these are not live chain calls. */

const seller = getAddress("0x1111111111111111111111111111111111111111");
const buyer = getAddress("0x2222222222222222222222222222222222222222");
const other = getAddress("0x3333333333333333333333333333333333333333");
const resolver = getAddress("0x4444444444444444444444444444444444444444");
const token = getAddress("0x5555555555555555555555555555555555555555");
const amount = BigInt(1_000_000);
const paymentWindow = BigInt(86_400);
const createdAt = BigInt(1_000_000);

function invoice(status: number = invoiceStatus.Created): InvoiceRecord {
  return {
    seller,
    buyer,
    amount,
    status,
    createdAt,
    paidAt: status === invoiceStatus.Paid ? createdAt + BigInt(1) : BigInt(0),
  };
}

const eligible = {
  connected: buyer,
  chainId: 44005,
  expectedChainId: 44005,
  escrowStatus: "ok" as const,
  tokenAddress: token,
  invoice: invoice(),
  resolver,
  paymentWindow,
  timestamp: createdAt + BigInt(10),
  balance: amount,
  allowance: amount,
};

describe("buyer payment eligibility (mocked)", () => {
  it("allows the buyer on Aevum while the payment window is open", () => {
    const result = evaluatePay(eligible);
    assert.equal(result.blocker, null);
    assert.equal(result.role, "buyer");
    assert.equal(result.canPay, true);
    assert.equal(result.canApprove, false);
    assert.equal(result.approvalRequired, false);
  });

  it("blocks the wrong wallet, including seller and resolver", () => {
    assert.equal(evaluatePay({ ...eligible, connected: seller }).blocker, "not-buyer");
    assert.equal(evaluatePay({ ...eligible, connected: other }).blocker, "not-buyer");
    assert.equal(evaluatePay({ ...eligible, connected: resolver }).blocker, "not-buyer");
    assert.equal(evaluatePay({ ...eligible, connected: undefined }).blocker, "wallet-disconnected");
  });

  it("blocks the wrong network", () => {
    assert.equal(evaluatePay({ ...eligible, chainId: 1 }).blocker, "wrong-chain");
    assert.equal(evaluatePay({ ...eligible, chainId: undefined }).blocker, "wrong-chain");
  });

  it("blocks after the payment deadline using chain time, not a guessed clock", () => {
    const closed = evaluatePay({
      ...eligible,
      timestamp: createdAt + paymentWindow,
    });
    assert.equal(closed.blocker, "payment-window-closed");
    const open = evaluatePay({
      ...eligible,
      timestamp: createdAt + paymentWindow - BigInt(1),
    });
    assert.equal(open.blocker, null);
  });

  it("blocks insufficient balance and does not compare with floating point", () => {
    const short = evaluatePay({ ...eligible, balance: amount - BigInt(1) });
    assert.equal(short.blocker, "insufficient-balance");
    assert.equal(short.canPay, false);
    assert.equal(short.canApprove, false);
  });

  it("blocks missing escrow, missing invoice, and terminal statuses", () => {
    assert.equal(
      evaluatePay({ ...eligible, escrowStatus: "missing" }).blocker,
      "escrow-missing",
    );
    assert.equal(evaluatePay({ ...eligible, invoice: undefined }).blocker, "invoice-not-found");
    assert.equal(
      evaluatePay({ ...eligible, invoice: invoice(invoiceStatus.None) }).blocker,
      "invoice-not-found",
    );
    assert.equal(
      evaluatePay({ ...eligible, invoice: invoice(invoiceStatus.Paid) }).blocker,
      "already-paid",
    );
    assert.equal(
      evaluatePay({ ...eligible, invoice: invoice(invoiceStatus.Expired) }).blocker,
      "terminal-status",
    );
  });
});

describe("allowance and exact-amount approval (mocked)", () => {
  it("skips approval when existing allowance covers the invoice amount", () => {
    assert.equal(allowanceCovers(amount, amount), true);
    assert.equal(approvalRequired(amount, amount), false);
    assert.equal(evaluatePay(eligible).canPay, true);
    assert.equal(evaluatePay(eligible).approvalRequired, false);
  });

  it("requires exact-amount approval when allowance is below the invoice amount", () => {
    const result = evaluatePay({ ...eligible, allowance: amount - BigInt(1) });
    assert.equal(result.blocker, null);
    assert.equal(result.approvalRequired, true);
    assert.equal(result.canApprove, true);
    assert.equal(result.canPay, false);
    const value = exactApprovalAmount(amount);
    assert.equal(value, amount);
    assert.equal(isUnlimitedApproval(value), false);
  });

  it("rechecks allowance after a successful approval receipt", () => {
    assert.deepEqual(
      verifyApprovalReceipt({
        receiptStatus: "success",
        allowance: amount,
        amount,
      }),
      { status: "ok" },
    );
    assert.deepEqual(
      verifyApprovalReceipt({
        receiptStatus: "success",
        allowance: amount - BigInt(1),
        amount,
      }),
      { status: "insufficient-allowance" },
    );
  });

  it("treats a reverted approval receipt as a failed approval, not payment", () => {
    assert.deepEqual(
      verifyApprovalReceipt({
        receiptStatus: "reverted",
        allowance: amount,
        amount,
      }),
      { status: "reverted" },
    );
  });
});

describe("payment receipt and post-payment status (mocked)", () => {
  it("requires a successful receipt and on-chain Paid status", () => {
    assert.deepEqual(
      verifyPaymentReceipt({
        receiptStatus: "success",
        invoiceStatus: invoiceStatus.Paid,
      }),
      { status: "paid" },
    );
  });

  it("does not treat a reverted payment as success", () => {
    assert.deepEqual(
      verifyPaymentReceipt({
        receiptStatus: "reverted",
        invoiceStatus: invoiceStatus.Paid,
      }),
      { status: "reverted" },
    );
  });

  it("does not treat a successful receipt as paid if status is not Paid", () => {
    assert.deepEqual(
      verifyPaymentReceipt({
        receiptStatus: "success",
        invoiceStatus: invoiceStatus.Created,
      }),
      { status: "unverified" },
    );
  });
});

describe("approval and payment error mapping (mocked)", () => {
  it("maps wallet rejection for approval and payment", () => {
    const error = new UserRejectedRequestError(new Error("denied"));
    assert.equal(isUserRejection(error), true);
    assert.equal(payInvoiceActionMessage(error, "approve"), "Request rejected in the wallet.");
    assert.equal(payInvoiceActionMessage(error, "pay"), "Request rejected in the wallet.");
  });
});

describe("duplicate submission prevention (mocked)", () => {
  it("rejects a second action while a transaction is in flight", () => {
    const lock = { current: false };
    assert.equal(acquireSubmissionLock(lock), true);
    assert.equal(acquireSubmissionLock(lock), false);
    releaseSubmissionLock(lock);
    assert.equal(acquireSubmissionLock(lock), true);
  });

  it("treats signature and receipt phases as busy", () => {
    assert.equal(isPayBusy("approving-signature"), true);
    assert.equal(isPayBusy("approving-receipt"), true);
    assert.equal(isPayBusy("paying-signature"), true);
    assert.equal(isPayBusy("paying-receipt"), true);
    assert.equal(isPayBusy("approved"), false);
    assert.equal(isPayBusy("idle"), false);
    assert.equal(isPayBusy("paid"), false);
  });
});
