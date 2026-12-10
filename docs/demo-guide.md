# QDay Escrow — screenshot and demo guide

Honest capture only. **The Escrow contract has not been deployed to QDay Aevum.** `NEXT_PUBLIC_ESCROW_ADDRESS` is empty in `web/.env.example`. Do not invent an escrow address, invoice records, or transaction hashes. Do not send wallet transactions for this guide.

Routes that exist today:

- `/` — dashboard (`web/app/page.tsx`)
- `/invoices/[id]` — invoice detail (`web/app/invoices/[id]/page.tsx`)

There is no in-app demo or mock-data mode. Unit tests under `web/lib/` are not a UI.

---

## Part 1 — Production screenshots

Use the **production** Next.js server so the Next.js **N** development indicator is not on screen. Scripts live in `web/package.json`: `build` → `next build`, `start` → `next start`.

### 1. Stop the development server

From the terminal that is running `npm run dev` in `web/`:

- Press **Ctrl+C** once and wait until the process exits.

If something is still bound to port 3000:

```bash
lsof -nP -iTCP:3000 -sTCP:LISTEN
```

Stop that process only if you started it. Do not kill unrelated apps.

### 2. Production build

```bash
cd web
npm run build
```

Expect a successful Next.js production build of `/` and `/invoices/[id]`. Do not set `NEXT_PUBLIC_ESCROW_ADDRESS` for these shots.

### 3. Production server

```bash
cd web
npm start
```

Default URL: [http://localhost:3000](http://localhost:3000)

If 3000 is taken, Next will print another port. Use that URL. Leave `web/.env.example` as the template; do not create a real `.env.local` with a fake escrow.

### 4. Hide the Next.js development indicator

`npm start` after `npm run build` does **not** show the Turbopack **N** overlay. If you still see it, you are on `npm run dev` — stop it and use `npm start` instead.

Also hide:

- Browser bookmarks bar if it crowds the shot (optional)
- Wallet extension popups
- OS notifications

Wait until **Configured tUSD8** shows `name()`, `symbol()`, and `decimals()` (6) instead of “Loading tUSD8 metadata…”. That read uses the official token on Aevum RPC; it does not mean Escrow is deployed.

### 5. Recommended viewports

The UI is a centered column (`max-w-3xl`). Do not stretch a browser to fill a 34-inch ultrawide: the app stays a ~768px column and the shot looks empty.

| Target | CSS viewport | How to set it |
|---|---|---|
| 15-inch MacBook | **1440 × 900** | Typical scaled 15" Retina. Chrome DevTools device mode, or a full-screen browser on that laptop. |
| 34-inch ultrawide | **1440 × 900** or **1920 × 1080** window | Do **not** capture native **3440 × 1440** full-bleed. Size a window to 1440×900 or 1920×1080 so the column fills the frame. |

Zoom **100%**. Prefer a dark browser chrome or full-page capture of the page content.

### 6. What to capture (honest, undeployed)

**Wallet disconnected** (no Connect click required):

1. **Main dashboard** — `/` — header (Waypoint 44005, tUSD8 Escrow, Connect wallet), chips (Testnet, tUSD8 · 6 decimals, Chain 44005), then the panels below.
2. **Contract configuration** — Telemetry panel: notice that `NEXT_PUBLIC_ESCROW_ADDRESS` is empty and escrow reads are skipped; **Configured tUSD8** with official `0x456569838f1d43009A91ebA4263147Afd7233483` (official default).
3. **Invoice lookup** — Nav chart: ID field and **View invoice**.
4. **Welcome** — Mission brief (optional extra crop).

Then:

5. **Invoice detail, undeployed** — `/invoices/1` — “Invoice 1”, back link, Connect, and the notice that escrow is not deployed and invoice reads are skipped. No fake status table.

Optional extra (do not treat as a live invoice): `/invoices/0` shows invalid-ID copy only.

**Do not** screenshot Create / Your invoices / Resolve / Pay as if they hold live invoices. Those panels appear only after a wallet is connected, and they stay blocked or empty until escrow is configured.

### 7. Full dashboard without cutting content

The dashboard is taller than one 900px viewport. Capture the **full page**:

- **macOS:** Screenshot toolbar → **Capture Entire Page** in Safari, or Chrome **DevTools → Command menu → Capture full size screenshot**.
- Or take two overlapping shots: (1) header + contract config + lookup, (2) welcome / remaining panels; keep the undeployed notice visible in at least one.

Do not crop out “Escrow contract has not been deployed.”

### Screenshot checklist

- [ ] Dev server stopped; `npm run build` then `npm start`
- [ ] No Next.js **N** overlay
- [ ] Viewport 1440×900 (or 1920×1080 on ultrawide), zoom 100%
- [ ] tUSD8 metadata loaded (not “Loading…”)
- [ ] `/` full page or stacked shots: header, contract config (official tUSD8 + empty escrow), lookup
- [ ] `/invoices/1` undeployed notice
- [ ] No fabricated invoice IDs, amounts, or tx hashes in captions
- [ ] Caption: testnet UI; **Escrow not deployed on Aevum**

---

## Part 2 — 60–90 second demo script

Speak to **what is built** and **what is on screen**. Do not say a payment or settlement happened.

### Legend

| Tag | Meaning |
|---|---|
| **Contract + UI** | Implemented in `Escrow.sol` and wired in the frontend |
| **UI now** | Visible with empty escrow, no wallet required unless noted |
| **Needs deploy** | Requires a verified Aevum Escrow address in `NEXT_PUBLIC_ESCROW_ADDRESS` (and usually a wallet on chain 44005) |

### Narration and on-screen actions (~75s)

**0:00–0:12 — Problem**  
*On screen:* `/` dashboard, disconnected.  
*Say:* “Paying someone in tokens before delivery is a trust problem. Direct tUSD8 has no hold. Off-chain custody is just another middleman.”  
**Contract + UI:** product copy and layout. **UI now:** this landing page. **Needs deploy:** none for this beat.

**0:12–0:22 — Invoice escrow**  
*On screen:* scroll **Contract configuration** so the empty-escrow notice and official tUSD8 are visible.  
*Say:* “QDay Escrow locks tUSD8 per invoice in a Solidity contract on Aevum. For paid invoices, funds are released or returned through buyer confirmation, seller claim, seller refund, or a designated resolver's decision. Unpaid invoices can expire when their payment window closes.”  
**Contract + UI:** `Escrow` immutable token, resolver, windows. **UI now:** config + tUSD8 metadata from RPC. **Needs deploy:** live `token()` / windows from Escrow.

**0:22–0:32 — Create**  
*On screen:* stay on `/`; optionally hover **Connect wallet** — do not send a tx. Mention Create is implemented but blocked.  
*Say:* “A seller creates an invoice for a buyer and amount. That write is implemented in the contract and the UI. It is disabled until Escrow is deployed.”  
**Contract + UI:** `createInvoice`. **UI now:** lookup + welcome; Create only after connect, with “not deployed” blocker. **Needs deploy:** an actual create tx.

**0:32–0:42 — Pay**  
*On screen:* `/invoices/1` undeployed state (or stay on lookup and say detail exists).  
*Say:* “The buyer approves tUSD8 and pays into the contract before the payment window. Tokens sit in escrow, not with the seller. We are not sending a payment today — there is no deployed Escrow.”  
**Contract + UI:** `approve` + `payInvoice`. **UI now:** no pay panel without a loaded invoice. **Needs deploy:** pay flow.

**0:42–0:55 — Confirm, claim, refund**  
*Say:* “While Paid, the buyer can confirm delivery and release funds. After the confirm window, the seller can claim — that timeout is not proof of delivery. Before the deadline, the seller can refund the buyer.”  
**Contract + UI:** `confirmDelivery`, `claimRelease`, `refundBySeller`. **UI now:** not shown without a Paid invoice. **Needs deploy:** those buttons on invoice detail.

**0:55–1:08 — Dispute and resolver**  
*Say:* “Buyer or seller can raise a dispute while Paid and inside the window. Only the immutable resolver can send the full amount to seller or buyer. No split, no appeal.”  
**Contract + UI:** `raiseDispute`, `resolveDispute`. **UI now:** resolver list hidden unless the connected wallet is `resolver()`. **Needs deploy:** disputed invoices and resolve txs.

**1:08–1:25 — Stack and security**  
*On screen:* back to `/` header (Next.js UI, Aevum 44005).  
*Say:* “Solidity 0.8.37 and Foundry, OpenZeppelin token transfers, Next.js with Wagmi and viem, no backend. Foundry tests include an invariant campaign. Deploy script requires Aevum 44005 and tUSD8 `decimals()` equal to 6. Keys stay out of the frontend. This is a testnet hackathon build, not independently audited, and Escrow is not on Aevum yet.”  
**Contract + UI:** stack as in the root README. **UI now:** this screen. **Needs deploy:** production use of the contract.

If time is short, cut 0:42–0:55 to one sentence.

### Suggested on-screen actions (no transactions)

1. Open [http://localhost:3000](http://localhost:3000) on `npm start`.
2. Do **not** click Connect unless you only show the blocker — never confirm a MetaMask send.
3. Scroll dashboard: config → lookup → welcome.
4. Open `/invoices/1` for the undeployed detail notice.
5. Return to `/` for the closing stack line.

---

## Deployment limitations

- **`NEXT_PUBLIC_ESCROW_ADDRESS` is unset.** The app must not be described as live on Aevum.
- Create, pay, lifecycle, discovery, and resolve are **implemented** but **not executable** against a real Escrow until a verified deploy and a local `web/.env.local` (never commit it).
- Connecting a wallet without a deploy still cannot create or pay.
- Invoice discovery needs a deploy block (`NEXT_PUBLIC_ESCROW_DEPLOY_BLOCK`) for complete history; empty means a short lookback and incomplete results.
- v1 has no pause, resolver rotation, dispute timeout, unstick, split payouts, or buyer self-refund.
- Passing Foundry tests (106 tests; invariant 256 runs / 128,000 calls) is **not** an independent security audit.

**The application has not yet been deployed to Aevum.**
