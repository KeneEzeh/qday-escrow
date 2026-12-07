import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { describeInvoiceStatus, invoiceStatus } from "./invoice-status";
import { evaluateLifecycleAction } from "./invoice-lifecycle";
import { hypotheticalActions } from "./invoice-deadlines";
import type { InvoiceRecord } from "./invoice-record";
import { getAddress } from "viem";

/** Mocked unit tests. These are not live chain calls. */

const seller = getAddress("0x1111111111111111111111111111111111111111");
const buyer = getAddress("0x2222222222222222222222222222222222222222");

describe("unknown invoice status (mocked)", () => {
  it("marks Solidity enum values as known", () => {
    for (const value of Object.values(invoiceStatus)) {
      assert.equal(describeInvoiceStatus(value).known, true);
    }
  });

  it("fails safely for values outside the Solidity enum", () => {
    const unknown = describeInvoiceStatus(99);
    assert.equal(unknown.known, false);
    assert.match(unknown.label, /Unknown/);

    const invoice: InvoiceRecord = {
      seller,
      buyer,
      amount: BigInt(1),
      status: 99,
      createdAt: BigInt(1),
      paidAt: BigInt(0),
    };
    const evaluation = evaluateLifecycleAction("expireInvoice", {
      connected: buyer,
      chainId: 44005,
      expectedChainId: 44005,
      escrowStatus: "ok",
      invoice,
      paymentWindow: BigInt(10),
      timestamp: BigInt(100),
    });
    assert.equal(evaluation.ok, false);
    assert.deepEqual(
      hypotheticalActions({
        status: 99,
        role: "buyer",
        payment: { kind: "closed" },
        confirmation: undefined,
      }),
      [],
    );
  });
});
