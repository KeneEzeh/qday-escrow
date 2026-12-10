# QDay Escrow (frontend)

Next.js app for **tUSD8 invoice escrow** on **QDay Aevum testnet**. A seller creates an invoice, the buyer pays tUSD8 into the Escrow contract, and funds are released, refunded, expired, or paid out only after a designated resolver decides a dispute. The UI talks to the chain directly (Wagmi / viem). There is no application backend.

This is a testnet/hackathon client. It is not production-ready.

## Stack

Dependencies from `package.json`:

- **Next.js** 15 and **React** 19
- **TypeScript**
- **Tailwind CSS**
- **Wagmi** 3 (injected wallet only)
- **viem**
- **TanStack Query** (`@tanstack/react-query`)

## Features

- Connect an injected wallet (for example MetaMask) and detect QDay Aevum (chain ID 44005). Wrong-network wallets can switch to Aevum.
- Read-only contract configuration and invoice lookup by ID (no wallet required).
- Seller **create invoice** when escrow is configured and the wallet is on Aevum.
- Discover invoices for the connected wallet from `InvoiceCreated` / `InvoiceDisputed` logs, with current fields from `invoices(id)`.
- Invoice detail: status, parties, amounts, payment and confirmation windows vs Aevum block time, and wallet role.
- Buyer **pay** (tUSD8 approve + `payInvoice`).
- Lifecycle: buyer confirm delivery, seller refund, seller claim after the confirm window, expire unpaid invoices, raise a dispute.
- Resolver-only **resolve dispute** (full amount to seller or buyer). Shown when the connected address matches on-chain `resolver()`.

Writes are disabled until `NEXT_PUBLIC_ESCROW_ADDRESS` is a valid address.

## Network

| | |
|---|---|
| Network | QDay Aevum testnet |
| Chain ID | `44005` |
| RPC | `https://rpc-test.qday.info` |
| Explorer | `https://explorer-test.qday.info` |
| Official tUSD8 | `0x456569838f1d43009A91ebA4263147Afd7233483` |
| tUSD8 decimals | `6` |

Native gas token is tQDAY (18 decimals). Invoice amounts are tUSD8 base units (6 decimals).

Optional public env vars (`NEXT_PUBLIC_AEVUM_CHAIN_ID`, `NEXT_PUBLIC_AEVUM_RPC`, `NEXT_PUBLIC_AEVUM_EXPLORER`, `NEXT_PUBLIC_TUSD8_ADDRESS`) default to the values above when unset. Invalid values are not replaced with a fake escrow address.

## Environment

Copy `web/.env.example` to `web/.env.local` (never commit `.env.local`). Restart the Next.js process after changing it.

| Variable | Purpose |
|---|---|
| `NEXT_PUBLIC_ESCROW_ADDRESS` | Deployed Escrow contract. Leave **empty** until a verified Aevum deployment exists. Empty means escrow is not configured; reads and writes that need the contract are skipped. Do not invent or paste an unverified address. |
| `NEXT_PUBLIC_ESCROW_DEPLOY_BLOCK` | First block for `InvoiceCreated` / `InvoiceDisputed` log scans. Leave empty to scan only the recent lookback window (results are marked incomplete). Set to the deployment (or first relevant) block after a real deploy. Do not guess. |

Frontend env is public (`NEXT_PUBLIC_*`). **Do not put private keys, RPC secrets, or other credentials in these variables.** Deployer keys belong only in an untracked `contracts/.env`, not in this app.

## Local development

This directory uses **npm** (`package-lock.json`). From `web/`:

```bash
npm install
npm run dev
```

Dev server: [http://localhost:3000](http://localhost:3000) (`next dev --turbopack`).

| Command | Script |
|---|---|
| `npm run lint` | `next lint` |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | compile tests, then `node --test` |
| `npm run build` | `next build` |
| `npm start` | `next start` (production server after build) |

## Contracts

The app calls the deployed **Escrow** contract (`web/lib/escrow-abi.ts`) and the escrow’s ERC-20 **token** (official tUSD8 unless `token()` differs). Amounts use on-chain `decimals()`.

`resolver` is set in the Escrow constructor and is **immutable**. Only that address may call `resolveDispute`. On a disputed invoice it chooses whether the full amount goes to the seller or the buyer. There is no on-chain evidence, voting, or appeal. A wallet or multisig may be used as that address operationally; this frontend does not implement a multisig.

## Status

The frontend is implemented. **A live Escrow deployment on Aevum must not be assumed.** `web/.env.example` leaves `NEXT_PUBLIC_ESCROW_ADDRESS` empty on purpose. Do not claim or hardcode a contract address until a verified deploy is recorded and that env var is set locally.
