import { describe, it } from "node:test";

/**
 * Live on-chain payInvoice / approve checks are skipped.
 * NEXT_PUBLIC_ESCROW_ADDRESS is empty and no escrow is deployed on Aevum.
 */
describe("live on-chain payInvoice (requires deployed escrow)", { skip: true }, () => {
  it("approves exact tUSD8 and pays a Created invoice on Aevum 44005", () => {
    /* skipped until escrow is deployed */
  });
});
