import { describe, it } from "node:test";

/**
 * Live on-chain createInvoice checks are skipped.
 * NEXT_PUBLIC_ESCROW_ADDRESS is empty and no escrow is deployed on Aevum.
 * F5 verification uses mocked unit tests for validation, blockers, receipts, and events.
 */
describe("live on-chain createInvoice (requires deployed escrow)", { skip: true }, () => {
  it("broadcasts createInvoice on Aevum 44005 and reads InvoiceCreated", () => {
    /* skipped until escrow is deployed */
  });
});
