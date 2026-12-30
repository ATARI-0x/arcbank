# ArcBank

> Built with Arc Studio - money-powered apps in minutes

This is the **project memory** - what Arc Studio remembers about building this app. It helps future agents (or humans) understand and extend the project.

---

## What This App Does

ArcBank is read-only wallet analytics for **Arc Testnet** (chain 5042002). Search any address or connect a wallet to see USDC balance, tokens, transactions, transfers and gas analytics from real explorer/RPC data. It never sends transactions. No contracts are deployed; the Phase 3 identity Registry is a future design and must not be deployed without the user's explicit permission. Phase 1 is built; DeFi/NFT (Phase 2) and identity (Phase 3) are pending.

Rules: never fabricate data (use "Data unavailable"), keep gas fees separate from protocol/trading fees, Arc Testnet only, no mainnet.

## Tech Stack

- Frontend: React 18, Vite, TypeScript, Tailwind CSS
- Web3: wagmi v2, viem v2, ConnectKit
- Contracts: Solidity 0.8.28 + Foundry. Sources in `contracts/`, unit tests in `contracts/test/*.t.sol`. Build with `bun run contracts:build` (`forge build`), test with `bun run contracts:test` (`forge test`).
- Wallet: injected (MetaMask etc.) plus WalletConnect when `VITE_WALLETCONNECT_PROJECT_ID` is set; read-only, no write hooks
- Backend: Bun server in `server/` (port 3001), Vite proxies `/api` to it. Providers implement `server/providers/types.ts` (Blockscout primary, RPC fallback). Shared DTOs in `shared/types.ts`.
- Chain: Arc Testnet (Chain ID: 5042002, imported from `viem/chains`)
- Token: USDC (6 decimals) (Address: 0x3600000000000000000000000000000000000000, Chain: Arc Testnet)
- Toasts: Sonner

## Contracts

Foundry workspace in `contracts/` (root `foundry.toml`, `src = "contracts"`). `UserRegistry` and `PaymentHub` are implemented and tested locally (approved decisions: handles 3-20 chars `a-z0-9_`, first change immediate then every 30 days, no deletion, no owner/upgrade; PaymentHub requests need a registered payee, `bytes32` references, no fees/custody/pause). **Not deployed.** Never deploy without explicit user approval, testnet first; mainnet is out of scope. Tests use `MockUSDC` at the real USDC address; real Arc USDC needs Arc Foundry (fork tests are written but skipped). Deployed addresses: none yet.

## Key Files

- `src/App.tsx` - Routes
- `src/pages/` - Home, Explorer, WalletPage, Dashboard, ComingSoon
- `src/components/wallet/` - portfolio, tokens, activity, insights
- `server/` - data API; `bun run server`
- `src/components/` - UI components
- `src/config.ts` - wagmi config (chains, connectors, transports)

## Share links

- Starter apps already ship `getShareBase`, `buildShareLink` and `installShareSync` in `src/lib/share.ts`; import them instead of rewriting them.
- Keep shareable state in the URL path or query, not in the `#fragment`.
- Never put a secret (private key, claim secret, seed phrase, session token, API key) in the URL path or query, encoded or not: every in-app path and query is mirrored to the visitor's studio.arc.io address bar and browser history and reaches servers. A bearer claim secret goes only in the `#fragment` appended to the share link (`` `${await buildShareLink('/claim')}#${secret}` ``) and is read from `location.hash` on load. A link to the app's own share URL shown inside the app must be copy-only or open in a new tab with `target="_blank" rel="noopener noreferrer"`.
- Build every link a user copies or sends with `buildShareLink()` from `src/lib/share.ts`.
- Keep the `installShareSync()` call in `src/main.tsx` when editing it; it keeps the Studio address bar in step with in-app navigation.
- Navigate inside the app with relative links.

## To Run

```bash
bun install
bun run server   # backend on :3001
bun run dev      # frontend on :5173
```
