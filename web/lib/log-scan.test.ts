import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  LOG_LOOKBACK_WHEN_NO_DEPLOY_BLOCK,
  chunkRange,
  resolveScanRange,
} from "./log-scan";

/** Mocked unit tests. These are not live chain calls and do not invent RPC limits. */

describe("historical log scan range (mocked)", () => {
  it("marks coverage incomplete when the deploy block is unset", () => {
    const latest = BigInt(500_000);
    const range = resolveScanRange({ latestBlock: latest });
    assert.equal(range.coverage.kind, "lookback");
    if (range.coverage.kind === "lookback") {
      assert.equal(range.coverage.lookback, LOG_LOOKBACK_WHEN_NO_DEPLOY_BLOCK);
    }
    assert.equal(range.toBlock, latest);
    assert.equal(range.fromBlock, latest - LOG_LOOKBACK_WHEN_NO_DEPLOY_BLOCK);
  });

  it("uses the configured deploy block when present", () => {
    const range = resolveScanRange({
      latestBlock: BigInt(1_000),
      deployBlock: BigInt(40),
    });
    assert.equal(range.coverage.kind, "from_deploy_block");
    assert.equal(range.fromBlock, BigInt(40));
    assert.equal(range.toBlock, BigInt(1_000));
  });

  it("chunks inclusive ranges without inventing extra blocks", () => {
    const chunks = chunkRange(BigInt(0), BigInt(9), BigInt(4));
    assert.deepEqual(chunks, [
      { fromBlock: BigInt(0), toBlock: BigInt(3) },
      { fromBlock: BigInt(4), toBlock: BigInt(7) },
      { fromBlock: BigInt(8), toBlock: BigInt(9) },
    ]);
  });
});
