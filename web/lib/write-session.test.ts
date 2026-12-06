import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { getAddress } from "viem";
import {
  beginWrite,
  createWriteSession,
  discoveryInvalidationKey,
  finishWrite,
  isCurrentWrite,
  receiptSenderMatches,
  senderMismatchMessage,
  shouldInvalidateDiscovery,
  shouldShowDuplicateSubmit,
  syncWriteIdentity,
} from "./write-session";

/** Mocked unit tests. These are not live chain calls. */

const alice = getAddress("0x1111111111111111111111111111111111111111");
const bob = getAddress("0x2222222222222222222222222222222222222222");
const escrow = getAddress("0x3333333333333333333333333333333333333333");

describe("write session identity (mocked)", () => {
  it("prevents a second submission while one is in flight for the same identity", () => {
    const session = createWriteSession({ account: alice, chainId: 44005 });
    const first = beginWrite(session, { account: alice, chainId: 44005 });
    assert.equal(first.ok, true);
    const second = beginWrite(session, { account: alice, chainId: 44005 });
    assert.equal(second.ok, false);
    if (!second.ok) {
      assert.equal(second.identityChanged, false);
      assert.equal(shouldShowDuplicateSubmit(second), true);
    }
    finishWrite(session);
    assert.equal(beginWrite(session, { account: alice, chainId: 44005 }).ok, true);
  });

  it("invalidates generation on account change before a new write can use stale state", () => {
    const session = createWriteSession({ account: alice, chainId: 44005 });
    const started = beginWrite(session, { account: alice, chainId: 44005 });
    assert.equal(started.ok, true);
    const switched = beginWrite(session, { account: bob, chainId: 44005 });
    assert.equal(switched.ok, false);
    if (!switched.ok) {
      assert.equal(switched.identityChanged, true);
      assert.equal(shouldShowDuplicateSubmit(switched), false);
    }
    assert.equal(isCurrentWrite(session, started.generation), false);
  });

  it("invalidates generation on chain change before a new write can use stale state", () => {
    const session = createWriteSession({ account: alice, chainId: 44005 });
    const started = beginWrite(session, { account: alice, chainId: 44005 });
    assert.equal(started.ok, true);
    const switched = beginWrite(session, { account: alice, chainId: 1 });
    assert.equal(switched.ok, false);
    if (!switched.ok) {
      assert.equal(switched.identityChanged, true);
      assert.equal(shouldShowDuplicateSubmit(switched), false);
    }
    assert.equal(isCurrentWrite(session, started.generation), false);
  });

  it("does not attach duplicate-click feedback to a different identity", () => {
    const session = createWriteSession({ account: alice, chainId: 44005 });
    assert.equal(beginWrite(session, { account: alice, chainId: 44005 }).ok, true);
    const clickAfterSwitch = beginWrite(session, { account: bob, chainId: 44005 });
    assert.equal(shouldShowDuplicateSubmit(clickAfterSwitch), false);
  });

  it("allows a new identity to submit after an old transaction finishes", () => {
    const session = createWriteSession({ account: alice, chainId: 44005 });
    const oldWrite = beginWrite(session, { account: alice, chainId: 44005 });
    assert.equal(oldWrite.ok, true);
    syncWriteIdentity(session, { account: bob, chainId: 44005 });
    assert.equal(isCurrentWrite(session, oldWrite.generation), false);
    finishWrite(session);
    const next = beginWrite(session, { account: bob, chainId: 44005 });
    assert.equal(next.ok, true);
    assert.equal(isCurrentWrite(session, next.generation), true);
  });

  it("treats a receipt sender mismatch as confirmed-but-unattributed, not a revert", () => {
    assert.equal(receiptSenderMatches(undefined, alice), false);
    assert.equal(receiptSenderMatches(bob, alice), false);
    assert.equal(receiptSenderMatches(alice, alice), true);
    const message = senderMismatchMessage(bob);
    assert.match(message, /confirmed on-chain/i);
    assert.doesNotMatch(message, /cancel/i);
    assert.doesNotMatch(message, /revert/i);
    assert.equal(
      shouldInvalidateDiscovery({ receiptStatus: "success", senderMatched: false }),
      false,
    );
  });

  it("does not invalidate discovery for reverted receipts", () => {
    assert.equal(
      shouldInvalidateDiscovery({ receiptStatus: "reverted", senderMatched: true }),
      false,
    );
    assert.equal(
      shouldInvalidateDiscovery({ receiptStatus: "success", senderMatched: true }),
      true,
    );
    const aliceKey = discoveryInvalidationKey(escrow, alice);
    const bobKey = discoveryInvalidationKey(escrow, bob);
    assert.notDeepEqual(aliceKey, bobKey);
    assert.equal(aliceKey[2], alice);
  });
});
