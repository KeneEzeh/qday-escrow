# QDay Escrow

Invoice-based **tUSD8** escrow for **QDay Aevum** testnet. A seller and a buyer lock payment in a smart contract until delivery is confirmed, a window expires, a refund is issued, or a designated resolver decides a dispute.

**Problem.** Paying a counterparty on a testnet (or any chain) before goods or work are delivered requires trust. Sending tUSD8 directly has no hold, no shared record, and no on-chain way to dispute. Holding funds off-chain reintroduces a custodian.

**Solution.** `Escrow` holds tUSD8 per invoice. The buyer pays into the contract, not to the seller. Release, refund, expiry, and dispute follow fixed rules and two time windows. A single immutable resolver may decide a disputed invoice; it cannot be a party to that invoice.

This is a hackathon/testnet project. It is not production-ready.

## How it works

1. **Seller** calls `createInvoice` for a buyer and amount. Status becomes `Created`.
2. **Buyer** pays that amount in tUSD8 (`approve` + `payInvoice`) before `createdAt + paymentWindow`. Status becomes `Paid`; tokens sit in the contract.
3. **Buyer** may `confirmDelivery` while `Paid` (no extra time gate). Tokens go to the seller; status `Released`.
4. After `paidAt + confirmWindow`, the **seller** may `claimRelease`. A timeout is **not** proof of delivery.
5. Before that confirmation deadline, the **seller** may `refundBySeller` (tokens return to the buyer).
6. Before the same deadline, **buyer or seller** may `raiseDispute`. Tokens stay locked; status `Disputed`.
7. Only the designated **resolver** may `resolveDispute`, sending the full amount to the seller (`Released`) or the buyer (`Refunded`).

Unpaid invoices can be `expireInvoice` once the payment window closes. v1 has no pause, resolver rotation, dispute timeout, unstick, split payouts, or buyer self-refund.

## Key features

- Invoice **creation** (seller) and **lookup** by ID
- **Injected wallet** connection and Aevum network detection
- On-chain **payment** and the lifecycle above
- **Refunds** and resolver **dispute** decisions
- **Discovery** of invoices for the connected wallet and **status** plus window tracking vs Aevum block time

The UI talks to the chain directly. There is no application backend. Writes stay disabled until a valid escrow address is configured in the frontend env.

## Architecture

| Layer | Role |
|---|---|
| Solidity `Escrow` | Immutable `token`, `resolver`, `paymentWindow`, and `confirmWindow`. Invoice records and token movement. |
| Next.js app (`web/`) | Dashboard, invoice pages, forms, and read-only config. |
| Wagmi + viem | Injected wallet, Aevum RPC, contract reads/writes. TanStack Query caches reads. |

The browser uses the Escrow ABI and the escrow’s ERC-20 (`token()`, intended to be official tUSD8). Amounts use on-chain `decimals()`.

## Technology stack

- **Solidity** 0.8.37, EVM **shanghai**, **Foundry**, OpenZeppelin Contracts (IERC20, SafeERC20, ReentrancyGuard)
- **Next.js** 15, **React** 19, **TypeScript**
- **Tailwind CSS**
- **Wagmi** 3 (injected connector only), **viem**
- **TanStack Query**

## Network (QDay Aevum testnet)

| | |
|---|---|
| Chain ID | `44005` |
| RPC | `https://rpc-test.qday.info` |
| Explorer | `https://explorer-test.qday.info` |
| Official tUSD8 | `0x456569838f1d43009A91ebA4263147Afd7233483` |
| tUSD8 decimals | `6` |
| Native gas | tQDAY (18 decimals) |

## Repository structure

```
web/                 Next.js client (UI, Wagmi, env)
contracts/src/       Escrow.sol
contracts/test/      Foundry unit and invariant tests
contracts/script/    DeployEscrow.s.sol (Aevum-only)
```

Setup, env vars, and commands: **[Frontend documentation](web/README.md)** and **[Smart contract documentation](contracts/README.md)**.

## Testing

Latest local Foundry run (solc 0.8.37, shanghai): **106** tests passed (105 Escrow + 1 invariant). Invariant `invariant_escrowBalanceCoversPaidAndDisputed`: **256** runs, depth 500, **128,000** calls.

Passing tests are **not** an independent security audit. The invariant checks that the escrow token balance covers `Paid` and `Disputed` liabilities; it does not prove the contract is safe.

## Current deployment status

**The Escrow contract has not been deployed to Aevum.** This repository does not record an escrow address or deploy transaction. `web/.env.example` leaves `NEXT_PUBLIC_ESCROW_ADDRESS` empty on purpose. Do not invent or paste an unverified address.

## Security

- Never commit private keys or a real `.env` / `.env.local`. Copy `contracts/.env.example` and `web/.env.example` locally only. Frontend `NEXT_PUBLIC_*` values are public; deployer keys belong only in an untracked `contracts/.env`.
- Resolver authority is exclusive and immutable. A disputed invoice is decided solely by that address.
- Official tUSD8 may be an upgradeable proxy; this project has not independently verified upgrade control.
- **Hackathon / Aevum testnet only. Not independently audited. Do not use with real value.**

## License

This project is licensed under the MIT License. See the [LICENSE](LICENSE) file for details.

Third-party dependencies retain their respective licenses, including those in `contracts/lib/` and npm packages.
