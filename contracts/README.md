# QDay tUSD8 Escrow

Foundry (Solidity) escrow for **tUSD8** invoices on **QDay Aevum testnet**. A seller creates an invoice, the buyer pays tUSD8 into the contract, and funds are released to the seller, refunded to the buyer, or paid out by a designated resolver address with exclusive dispute-resolution authority.

This is a hackathon/testnet project. It is not production-ready and has not been independently audited.

## Architecture and invoice lifecycle

`Escrow` holds a single immutable ERC-20 (`token`), an immutable `resolver`, and two immutable windows (`paymentWindow`, `confirmWindow`). Each invoice is identified by a sequential id starting at 1.

Statuses: `None` → `Created` → `Paid` → `Released` | `Refunded` | `Disputed`, or `Created` → `Expired`.

| Action | Who | When | Effect |
|---|---|---|---|
| `createInvoice` | Seller | Anytime | `Created`. Resolver cannot be seller or buyer. |
| `payInvoice` | Buyer | Before `createdAt + paymentWindow` | Pulls `amount` of `token` into escrow; `Paid`. |
| `expireInvoice` | Anyone | At/after payment deadline, still `Created` | `Expired`. No tokens moved. |
| `confirmDelivery` | Buyer | While `Paid` (no time gate) | Transfers to seller; `Released`. |
| `claimRelease` | Seller | At/after `paidAt + confirmWindow` | Transfers to seller; `Released`. Timeout is **not** proof of delivery. |
| `refundBySeller` | Seller | While `Paid` and before confirm deadline | Transfers to buyer; `Refunded`. |
| `raiseDispute` | Buyer or seller | While `Paid` and before confirm deadline | `Disputed`. Tokens stay in escrow. |
| `resolveDispute` | Resolver only | While `Disputed` | Entire amount to seller (`Released`) or buyer (`Refunded`). |

v1 has no pause, no resolver rotation, no dispute timeout, no unstick, no split payouts, and no buyer self-refund.

## Constructor

```solidity
constructor(address token_, address resolver_, uint256 paymentWindow_, uint256 confirmWindow_)
```

| Parameter | Requirement |
|---|---|
| `token_` | Nonzero address with contract code (intended: official tUSD8). |
| `resolver_` | Nonzero address with exclusive `resolveDispute` authority. Immutable. Not a multisig in this contract; a multisig wallet may be used as this address for operational control, but none is implemented here. |
| `paymentWindow_` | `> 0` and `<= 365 days`. |
| `confirmWindow_` | `> 0` and `<= 365 days`. |

## Supported network (QDay Aevum testnet)

| | |
|---|---|
| Network | QDay Aevum testnet |
| Chain ID | `44005` |
| RPC | `https://rpc-test.qday.info` |
| Explorer | `https://explorer-test.qday.info` |
| Native gas token | tQDAY (18 decimals) |
| Official tUSD8 | `0x456569838f1d43009A91ebA4263147Afd7233483` |
| tUSD8 decimals | `6` |

Compiler (see `foundry.toml`): Solidity **0.8.37**, EVM **shanghai**.

## Build and test

From `contracts/`:

```shell
forge build
forge test -vv --no-match-contract EscrowInvariantTest
forge test -vv --match-contract EscrowInvariantTest
```

Do not treat these commands, or the results below, as an independent security audit.

### Latest local results (Shanghai, solc 0.8.37)

- **105** `EscrowTest` tests passed.
- **1** `EscrowInvariantTest` test passed (`invariant_escrowBalanceCoversPaidAndDisputed`).
- `EscrowInvariantTest` campaign: **256 runs**, **depth 500**, **128,000 calls** (via `EscrowHandler`).
- Full suite: **106** tests (`EscrowTest` + `EscrowInvariantTest`).

`EscrowInvariantTest` asserts that the escrow’s token balance is at least the sum of amounts on invoices in `Paid` or `Disputed`. Donations can make the balance larger. It does **not** prove the contract is free of vulnerabilities.

## Deployment configuration

Copy `.env.example` to `.env` in `contracts/`. **Never commit `.env` or any private key.**

| Variable | Purpose |
|---|---|
| `PRIVATE_KEY` | Deployer key (hex). Read by the script; never printed. |
| `TUSD8_ADDRESS` | Token passed to the constructor. `.env.example` sets the official Aevum tUSD8 address. |
| `RESOLVER_ADDRESS` | Immutable address with exclusive dispute-resolution authority. Optional operational choice: a multisig; not implemented in Escrow. |
| `PAYMENT_WINDOW` | Payment window in seconds. |
| `CONFIRM_WINDOW` | Confirmation window in seconds. |

`script/DeployEscrow.s.sol` reverts unless `block.chainid == 44005` (`WrongChain`). Before `vm.startBroadcast` it also checks:

- Token is nonzero (`ZeroTokenAddress`) and has deployed contract code (`TokenHasNoCode`).
- `IERC20Decimals(token).decimals()` **succeeds**. If that call reverts (missing or unsupported `decimals()`), the script stops and nothing is broadcast.
- The returned value equals `EXPECTED_TUSD8_DECIMALS` (`6`). Any other successful return reverts `UnexpectedDecimals(uint8)` and stops before broadcast.
- Resolver is nonzero (`ZeroResolverAddress`); windows are nonzero and `<= 365 days` (`InvalidWindow` / `WindowTooLong`).

### Deployment command — TESTNET ONLY

Aevum testnet only. Do **not** use this against mainnet or any other chain. Run from `contracts/` after creating a local `.env` (never committed):

```shell
forge script script/DeployEscrow.s.sol:DeployEscrow \
  --rpc-url https://rpc-test.qday.info \
  --broadcast \
  --chain-id 44005
```

Optional Blockscout verification — **TESTNET ONLY**. Same script, RPC, broadcast, and chain ID, plus verifier flags:

```shell
forge script script/DeployEscrow.s.sol:DeployEscrow \
  --rpc-url https://rpc-test.qday.info \
  --broadcast \
  --chain-id 44005 \
  --verifier blockscout \
  --verifier-url https://explorer-test.qday.info/api
```

This repository does not record a live Escrow deployment address until one is created on Aevum.

## Inspecting a deployed contract

After deploy, the script logs Escrow address, chain ID, token, resolver, and windows.

```shell
cast chain-id --rpc-url https://rpc-test.qday.info
cast call <ESCROW> "token()(address)" --rpc-url https://rpc-test.qday.info
cast call <ESCROW> "resolver()(address)" --rpc-url https://rpc-test.qday.info
cast call <ESCROW> "paymentWindow()(uint256)" --rpc-url https://rpc-test.qday.info
cast call <ESCROW> "confirmWindow()(uint256)" --rpc-url https://rpc-test.qday.info
```

Explorer: `https://explorer-test.qday.info/address/<ESCROW>`

Confirm `token()` equals `0x456569838f1d43009A91ebA4263147Afd7233483` and `chainid` is `44005`.

## Known limitations and trust assumptions

- **Resolver discretion.** `resolver` is a single address with exclusive `resolveDispute` authority. On a disputed invoice it alone chooses whether the full amount goes to the seller or the buyer. There is no on-chain evidence, voting, or appeal. A multisig *may* be used as that address for operational control; this project does not implement a multisig.
- **Resolver is immutable.** There is no pause, no resolver rotation, no dispute timeout, and no recovery/unstick path if the resolver is unavailable.
- **tUSD8 upgradeability (read-only RPC inspection).** Official tUSD8 EIP-1967 implementation/admin/beacon slots were empty. `owner()`, `admin()`, and `implementation()` succeeded; ZeppelinOS unstructured-storage slots matched those views. That is consistent with a **legacy ZeppelinOS-style upgradeable proxy**. This project has **not** independently verified who can upgrade the token or whether upgrade authority is still live.
- **Standard ERC-20 transfers.** Escrow uses OpenZeppelin `SafeERC20` and assumes the configured token does not charge fees on transfer, rebase, or otherwise change balances unexpectedly. A fee-on-transfer or rebasing token can break the accounting invariant.
- **Invariant scope.** `EscrowInvariantTest` checks coverage of Paid and Disputed liabilities only. Passing tests is not a proof of safety.
- **No independent security audit.** Do not use this contract with real value.

Amounts are token base units (tUSD8 has **6** decimals: `1 tUSD8` = `1000000`).
