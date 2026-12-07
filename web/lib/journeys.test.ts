import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress, type Address } from "viem";
import { createInvoiceBlocker } from "./validate-create-invoice";
import { parseTokenAmount } from "./parse-token-amount";
import {
  evaluatePay,
  exactApprovalAmount,
  verifyApprovalReceipt,
  verifyPaymentReceipt,
} from "./pay-invoice";
import { evaluateLifecycleAction, verifyLifecycleReceipt } from "./invoice-lifecycle";
import {
  evaluateResolveDispute,
  expectedStatusAfterResolve,
  verifyResolveReceipt,
} from "./resolve-dispute";
import { invoiceStatus } from "./invoice-status";
import type { InvoiceRecord } from "./invoice-record";
import {
  beginWrite,
  createWriteSession,
  finishWrite,
  isCurrentWrite,
  receiptSenderMatches,
  senderMismatchMessage,
  shouldInvalidateDiscovery,
  shouldShowDuplicateSubmit,
} from "./write-session";

/**
 * Mocked integration journeys. A local state machine mirrors Escrow.sol rules.
 * These are not live blockchain tests. Escrow is not deployed.
 */

const seller = getAddress("0x1111111111111111111111111111111111111111");
const buyer = getAddress("0x2222222222222222222222222222222222222222");
const resolver = getAddress("0x4444444444444444444444444444444444444444");
const token = getAddress("0x456569838f1d43009A91ebA4263147Afd7233483");
const paymentWindow = BigInt(100);
const confirmWindow = BigInt(50);
const chainId = 44005;
const decimals = 6;

type Chain = {
  timestamp: bigint;
  nextId: bigint;
  invoices: Map<string, InvoiceRecord>;
  balances: Map<string, bigint>;
  allowances: Map<string, bigint>;
};

function newChain(): Chain {
  return {
    timestamp: BigInt(1_000),
    nextId: BigInt(1),
    invoices: new Map(),
    balances: new Map([[buyer.toLowerCase(), BigInt(5_000_000)]]),
    allowances: new Map([[buyer.toLowerCase(), BigInt(0)]]),
  };
}

function invoiceOf(chain: Chain, id: bigint): InvoiceRecord {
  const invoice = chain.invoices.get(id.toString());
  assert.ok(invoice);
  return invoice;
}

function payInput(chain: Chain, connected: Address, invoice: InvoiceRecord) {
  return {
    connected,
    chainId,
    expectedChainId: chainId,
    escrowStatus: "ok" as const,
    tokenAddress: token,
    invoice,
    resolver,
    paymentWindow,
    timestamp: chain.timestamp,
    balance: chain.balances.get(connected.toLowerCase()),
    allowance: chain.allowances.get(connected.toLowerCase()),
  };
}

function lifeInput(chain: Chain, connected: Address, invoice: InvoiceRecord) {
  return {
    connected,
    chainId,
    expectedChainId: chainId,
    escrowStatus: "ok" as const,
    invoice,
    resolver,
    paymentWindow,
    confirmWindow,
    timestamp: chain.timestamp,
  };
}

function createOnChain(chain: Chain, actor: Address, buyerAddr: Address, amount: bigint): bigint {
  const blocker = createInvoiceBlocker({
    seller: actor,
    chainId,
    expectedChainId: chainId,
    escrowStatus: "ok",
    decimals,
    resolver,
  });
  assert.equal(blocker, null);
  if (buyerAddr === actor) {
    throw new Error("SelfInvoice");
  }
  if (actor === resolver || buyerAddr === resolver) {
    throw new Error("ResolverCannotBeParty");
  }
  const id = chain.nextId;
  chain.nextId = id + BigInt(1);
  chain.invoices.set(id.toString(), {
    seller: actor,
    buyer: buyerAddr,
    amount,
    status: invoiceStatus.Created,
    createdAt: chain.timestamp,
    paidAt: BigInt(0),
  });
  return id;
}

function approveOnChain(chain: Chain, actor: Address, invoice: InvoiceRecord): void {
  const evaluation = evaluatePay(payInput(chain, actor, invoice));
  assert.equal(evaluation.canApprove, true);
  const value = exactApprovalAmount(invoice.amount);
  chain.allowances.set(actor.toLowerCase(), value);
  const verified = verifyApprovalReceipt({
    receiptStatus: "success",
    allowance: value,
    amount: invoice.amount,
  });
  assert.equal(verified.status, "ok");
}

function payOnChain(chain: Chain, actor: Address, id: bigint): InvoiceRecord {
  const invoice = invoiceOf(chain, id);
  const evaluation = evaluatePay(payInput(chain, actor, invoice));
  assert.equal(evaluation.canPay, true);
  if (chain.timestamp >= invoice.createdAt + paymentWindow) {
    throw new Error("PaymentWindowClosed");
  }
  const next: InvoiceRecord = {
    ...invoice,
    status: invoiceStatus.Paid,
    paidAt: chain.timestamp,
  };
  chain.invoices.set(id.toString(), next);
  const balance = chain.balances.get(actor.toLowerCase()) ?? BigInt(0);
  chain.balances.set(actor.toLowerCase(), balance - invoice.amount);
  const verified = verifyPaymentReceipt({
    receiptStatus: "success",
    invoiceStatus: next.status,
  });
  assert.equal(verified.status, "paid");
  return next;
}

describe("mocked user journeys (not live chain)", () => {
  it("1. seller creates an invoice", () => {
    const chain = newChain();
    const parsed = parseTokenAmount("1.5", decimals);
    assert.equal(parsed.status, "ok");
    if (parsed.status !== "ok") {
      return;
    }
    const id = createOnChain(chain, seller, buyer, parsed.amount);
    const invoice = invoiceOf(chain, id);
    assert.equal(id, BigInt(1));
    assert.equal(invoice.status, invoiceStatus.Created);
    assert.equal(invoice.amount, BigInt(1_500_000));
    assert.equal(invoice.seller, seller);
    assert.equal(invoice.buyer, buyer);
  });

  it("2. buyer approves the exact amount and pays", () => {
    const chain = newChain();
    const id = createOnChain(chain, seller, buyer, BigInt(1_000_000));
    const created = invoiceOf(chain, id);
    assert.equal(evaluatePay(payInput(chain, seller, created)).blocker, "not-buyer");
    approveOnChain(chain, buyer, created);
    const paid = payOnChain(chain, buyer, id);
    assert.equal(paid.status, invoiceStatus.Paid);
    assert.equal(paid.paidAt, chain.timestamp);
  });

  it("3. buyer confirms delivery with no time restriction while Paid", () => {
    const chain = newChain();
    const id = createOnChain(chain, seller, buyer, BigInt(1_000_000));
    approveOnChain(chain, buyer, invoiceOf(chain, id));
    payOnChain(chain, buyer, id);
    chain.timestamp = chain.timestamp + confirmWindow + BigInt(10);
    const paid = invoiceOf(chain, id);
    const evaluation = evaluateLifecycleAction("confirmDelivery", lifeInput(chain, buyer, paid));
    assert.equal(evaluation.ok, true);
    const next = { ...paid, status: invoiceStatus.Released };
    chain.invoices.set(id.toString(), next);
    assert.equal(
      verifyLifecycleReceipt({
        receiptStatus: "success",
        expectedStatus: invoiceStatus.Released,
        readStatus: next.status,
      }).status,
      "ok",
    );
  });

  it("4. seller claims release at or after the confirmation deadline", () => {
    const chain = newChain();
    const id = createOnChain(chain, seller, buyer, BigInt(1_000_000));
    approveOnChain(chain, buyer, invoiceOf(chain, id));
    const paid = payOnChain(chain, buyer, id);
    assert.equal(
      evaluateLifecycleAction("claimRelease", lifeInput(chain, seller, paid)).ok,
      false,
    );
    chain.timestamp = paid.paidAt + confirmWindow;
    assert.equal(
      evaluateLifecycleAction("claimRelease", lifeInput(chain, seller, paid)).ok,
      true,
    );
  });

  it("5. seller refunds before the confirmation deadline", () => {
    const chain = newChain();
    const id = createOnChain(chain, seller, buyer, BigInt(1_000_000));
    approveOnChain(chain, buyer, invoiceOf(chain, id));
    const paid = payOnChain(chain, buyer, id);
    chain.timestamp = paid.paidAt + confirmWindow - BigInt(1);
    assert.equal(
      evaluateLifecycleAction("refundBySeller", lifeInput(chain, seller, paid)).ok,
      true,
    );
    chain.timestamp = paid.paidAt + confirmWindow;
    assert.equal(
      evaluateLifecycleAction("refundBySeller", lifeInput(chain, seller, paid)).ok,
      false,
    );
  });

  it("6. buyer or seller raises a dispute before the confirmation deadline", () => {
    const chain = newChain();
    const id = createOnChain(chain, seller, buyer, BigInt(1_000_000));
    approveOnChain(chain, buyer, invoiceOf(chain, id));
    const paid = payOnChain(chain, buyer, id);
    chain.timestamp = paid.paidAt + confirmWindow - BigInt(1);
    assert.equal(
      evaluateLifecycleAction("raiseDispute", lifeInput(chain, buyer, paid)).ok,
      true,
    );
    assert.equal(
      evaluateLifecycleAction("raiseDispute", lifeInput(chain, seller, paid)).ok,
      true,
    );
    chain.timestamp = paid.paidAt + confirmWindow;
    assert.equal(
      evaluateLifecycleAction("raiseDispute", lifeInput(chain, buyer, paid)).ok,
      false,
    );
  });

  it("7. resolver releases funds to the seller", () => {
    const disputed: InvoiceRecord = {
      seller,
      buyer,
      amount: BigInt(1_000_000),
      status: invoiceStatus.Disputed,
      createdAt: BigInt(1),
      paidAt: BigInt(10),
    };
    const ok = evaluateResolveDispute({
      connected: resolver,
      chainId,
      expectedChainId: chainId,
      escrowStatus: "ok",
      onChainResolver: resolver,
      invoice: disputed,
    });
    assert.equal(ok.ok, true);
    assert.equal(expectedStatusAfterResolve("release-to-seller"), invoiceStatus.Released);
    assert.equal(
      verifyResolveReceipt({
        receiptStatus: "success",
        expectedStatus: invoiceStatus.Released,
        readStatus: invoiceStatus.Released,
      }).status,
      "ok",
    );
    const asBuyer = evaluateResolveDispute({
      connected: buyer,
      chainId,
      expectedChainId: chainId,
      escrowStatus: "ok",
      onChainResolver: resolver,
      invoice: disputed,
    });
    assert.equal(asBuyer.ok, false);
  });

  it("8. resolver refunds the buyer", () => {
    const disputed: InvoiceRecord = {
      seller,
      buyer,
      amount: BigInt(1_000_000),
      status: invoiceStatus.Disputed,
      createdAt: BigInt(1),
      paidAt: BigInt(10),
    };
    const ok = evaluateResolveDispute({
      connected: resolver,
      chainId,
      expectedChainId: chainId,
      escrowStatus: "ok",
      onChainResolver: resolver,
      invoice: disputed,
    });
    assert.equal(ok.ok, true);
    assert.equal(expectedStatusAfterResolve("refund-buyer"), invoiceStatus.Refunded);
    const switchedAccount = evaluateResolveDispute({
      connected: seller,
      chainId,
      expectedChainId: chainId,
      escrowStatus: "ok",
      onChainResolver: resolver,
      invoice: disputed,
    });
    assert.equal(switchedAccount.ok, false);
  });

  it("9. anyone expires an unpaid invoice at or after the payment deadline", () => {
    const chain = newChain();
    const id = createOnChain(chain, seller, buyer, BigInt(1_000_000));
    const created = invoiceOf(chain, id);
    assert.equal(
      evaluateLifecycleAction("expireInvoice", lifeInput(chain, buyer, created)).ok,
      false,
    );
    chain.timestamp = created.createdAt + paymentWindow;
    assert.equal(
      evaluateLifecycleAction("expireInvoice", lifeInput(chain, resolver, created)).ok,
      true,
    );
  });

  it("does not apply a pending write to a newly selected account", () => {
    const session = createWriteSession({ account: seller, chainId });
    const started = beginWrite(session, { account: seller, chainId });
    assert.equal(started.ok, true);
    const afterSwitch = beginWrite(session, { account: buyer, chainId });
    assert.equal(afterSwitch.ok, false);
    assert.equal(shouldShowDuplicateSubmit(afterSwitch), false);
    assert.equal(isCurrentWrite(session, started.generation), false);
    assert.equal(receiptSenderMatches(buyer, seller), false);
    finishWrite(session);
    assert.equal(beginWrite(session, { account: buyer, chainId }).ok, true);
  });

  it("does not treat a confirmed mismatched sender as a revert or invalidate discovery", () => {
    assert.match(senderMismatchMessage(buyer), /confirmed on-chain/);
    assert.equal(
      shouldInvalidateDiscovery({ receiptStatus: "success", senderMatched: false }),
      false,
    );
    assert.equal(
      shouldInvalidateDiscovery({ receiptStatus: "reverted", senderMatched: true }),
      false,
    );
  });

  it("treats a successful receipt with a failed post-read as status-unavailable, not a revert", () => {
    assert.equal(
      verifyLifecycleReceipt({
        receiptStatus: "success",
        expectedStatus: invoiceStatus.Expired,
        readFailed: true,
      }).status,
      "status-unavailable",
    );
    assert.equal(
      verifyResolveReceipt({
        receiptStatus: "success",
        expectedStatus: invoiceStatus.Released,
        readFailed: true,
      }).status,
      "status-unavailable",
    );
  });

  it("blocks writes on the wrong chain", () => {
    const invoice: InvoiceRecord = {
      seller,
      buyer,
      amount: BigInt(1),
      status: invoiceStatus.Created,
      createdAt: BigInt(1),
      paidAt: BigInt(0),
    };
    const pay = evaluatePay({
      ...payInput(newChain(), buyer, invoice),
      chainId: 1,
    });
    assert.equal(pay.blocker, "wrong-chain");
    const life = evaluateLifecycleAction("expireInvoice", {
      ...lifeInput(newChain(), buyer, invoice),
      chainId: 1,
      timestamp: BigInt(10_000),
    });
    assert.equal(life.ok, false);
  });

  it("blocks a resolver from creating an invoice using the same preflight as the form", () => {
    const blocker = createInvoiceBlocker({
      seller: resolver,
      chainId,
      expectedChainId: chainId,
      escrowStatus: "ok",
      decimals: 6,
      resolver,
    });
    assert.equal(blocker, "seller-is-resolver");
  });
});
