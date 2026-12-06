import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseTokenAmount, scaleTokenUnits } from "./parse-token-amount";

/** Mocked unit tests. They do not send transactions or read Aevum. */

describe("parseTokenAmount (mocked)", () => {
  it("converts 6-decimal tUSD8 amounts with integer scaling", () => {
    const parsed = parseTokenAmount("1.25", 6);
    assert.deepEqual(parsed, {
      status: "ok",
      amount: scaleTokenUnits(BigInt(1), "25", 6),
      decimals: 6,
    });
    assert.equal(parsed.status === "ok" && parsed.amount, BigInt(1_250_000));
  });

  it("accepts the smallest 6-decimal unit", () => {
    const parsed = parseTokenAmount("0.000001", 6);
    assert.equal(parsed.status, "ok");
    if (parsed.status === "ok") {
      assert.equal(parsed.amount, BigInt(1));
    }
  });

  it("rejects empty, negative, zero, malformed, and excess precision", () => {
    assert.deepEqual(parseTokenAmount("", 6), { status: "invalid", reason: "empty" });
    assert.deepEqual(parseTokenAmount("-1", 6), {
      status: "invalid",
      reason: "negative",
    });
    assert.deepEqual(parseTokenAmount("0", 6), { status: "invalid", reason: "zero" });
    assert.deepEqual(parseTokenAmount("0.000000", 6), {
      status: "invalid",
      reason: "zero",
    });
    assert.deepEqual(parseTokenAmount("1e6", 6), {
      status: "invalid",
      reason: "malformed",
    });
    assert.deepEqual(parseTokenAmount("1.2.3", 6), {
      status: "invalid",
      reason: "malformed",
    });
    assert.deepEqual(parseTokenAmount(".5", 6), {
      status: "invalid",
      reason: "malformed",
    });
    assert.deepEqual(parseTokenAmount("1.", 6), {
      status: "invalid",
      reason: "malformed",
    });
    assert.deepEqual(parseTokenAmount("1,000", 6), {
      status: "invalid",
      reason: "malformed",
    });
    assert.deepEqual(parseTokenAmount("0.0000001", 6), {
      status: "invalid",
      reason: "excessive-precision",
    });
  });

  it("does not use floating-point conversion", () => {
    const parsed = parseTokenAmount("0.29", 6);
    assert.equal(parsed.status, "ok");
    if (parsed.status === "ok") {
      assert.equal(parsed.amount, BigInt(290000));
    }
  });

  it("rejects conversion when decimals are missing", () => {
    assert.deepEqual(parseTokenAmount("1", undefined), {
      status: "invalid",
      reason: "decimals-unavailable",
    });
  });
});
