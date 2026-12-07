import { describe, it } from "node:test";

/**
 * Live on-chain lifecycle actions are skipped.
 * NEXT_PUBLIC_ESCROW_ADDRESS is empty and no escrow is deployed on Aevum.
 */
describe("live on-chain invoice lifecycle (requires deployed escrow)", { skip: true }, () => {
  it("submits confirmDelivery, refundBySeller, claimRelease, raiseDispute, and expireInvoice", () => {
    /* skipped until escrow is deployed */
  });
});
