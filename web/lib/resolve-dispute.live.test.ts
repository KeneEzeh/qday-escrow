import { describe, it } from "node:test";

/**
 * Live on-chain resolveDispute checks are skipped.
 * NEXT_PUBLIC_ESCROW_ADDRESS is empty and no escrow is deployed on Aevum.
 */
describe("live on-chain resolveDispute (requires deployed escrow)", { skip: true }, () => {
  it("resolves a Disputed invoice as the on-chain resolver on Aevum 44005", () => {
    /* skipped until escrow is deployed */
  });
});
