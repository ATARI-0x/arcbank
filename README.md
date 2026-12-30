# ArcBank

Wallet analytics for Arc Testnet. Search any public address, or connect your wallet, to see its USDC balance, token holdings, transaction history, transfers and gas spend. Figures that cannot be sourced are labelled "Data unavailable" rather than estimated. ArcBank is read-only: it never sends a transaction.

Built with [Arc Studio](https://studio.arc.io)

## Features

- Wallet search without connecting a wallet
- MetaMask and browser wallet connection (WalletConnect when a project ID is set), with a prompt to switch to Arc Testnet
- Portfolio value, token balances and daily balance history
- Transaction history and token transfers, with filters
- Gas fees paid, average transaction cost, activity frequency, token volume and most-used contracts
- Total gas fees: lifetime, 24-hour, 7-day and 30-day network gas paid by a wallet as the sender, average fee, successful and failed counts, a 24H / 7D / 30D / All time chart, and a per-transaction breakdown with explorer links. Failed transactions are included because they still pay gas.
- Live Arc Testnet network activity on the homepage

Planned: DeFi and NFT analytics (Phase 2), onchain identity registry (Phase 3).

## Tech stack

Vite, React, TypeScript, Tailwind CSS, wagmi, viem, ConnectKit, React Router, and a small Bun backend that keeps provider keys off the browser.

## Development

Prerequisites: [Bun](https://bun.sh).

```bash
bun install
bun run server   # data API on http://localhost:3001
bun run dev      # app on http://localhost:5173 (proxies /api to the backend)
```

Check the gas totals against raw chain data for any wallet (backend must be running):

```bash
bun run server/verify-gas.ts <address>
```

Other commands:

```bash
bun run check      # lint and typecheck
bunx vite build    # production build
```

### Environment variables

All optional. Never commit real values.

| Variable | Purpose |
| --- | --- |
| `VITE_WALLETCONNECT_PROJECT_ID` | Enables WalletConnect in the connect dialog. Public value from WalletConnect Cloud. |
| `BLOCKSCOUT_API_KEY` | Server-side only. Raises explorer rate limits. |
| `BLOCKSCOUT_BASE_URL` | Server-side only. Overrides the explorer API base URL. |
| `RPC_URL_Arc_Testnet` | Server-side only. Dedicated Arc Testnet RPC endpoint. |
| `PORT` | Backend port. Defaults to 3001. |
| `GAS_CACHE_DIR` | Server-side only. Where scanned gas history is cached on disk. Defaults to `.cache/gas`. |
| `ARC_TESTNET_RPC_URL` | Optional RPC override for contract fork tests and deploys. |
| `RUN_FORK_TESTS`, `ARC_FOUNDRY` | Opt-in switches for contract fork tests. |
| `RPC_PROXY_BASE_URL`, `RPC_PROXY_TOKEN`, `RPC_PROXY_CHAINS` | Provisioned by Arc Studio. Optional elsewhere. |

## Smart contracts

A Foundry workspace for ArcBank's contracts (a shared user registry and a non-custodial USDC payment hub) lives in `contracts/`. Both are implemented and tested locally; nothing is deployed. Design docs and the testnet deployment process are in `contracts/README.md` and `contracts/DEPLOYMENT.md`.

```bash
bun run contracts:build
bun run contracts:test
bun run contracts:test:fork   # optional, needs network
```

## Data sources

- Balances, history, transfers and statistics: the public Arc Testnet explorer API (`explorer.testnet.arc.io`).
- Live USDC balance and block height: the Arc Testnet RPC (`rpc.testnet.arc.io`). Used automatically as a reduced fallback if the explorer is down.
- Providers sit behind one interface in `server/providers/`, so one can be replaced without touching the app.

## Network

Arc Testnet, chain ID 5042002. USDC is the native gas token and also has an ERC-20 interface with 6 decimals. ArcBank shows one USDC balance, never both views added together.

## Gas fee accuracy

- Every fee is `gasUsed × effectiveGasPrice` read from the transaction receipt over RPC, in the 18-decimal gas-token view, summed exactly and shown in USDC.
- Only transactions the wallet sent are counted. Pending transactions are skipped and each transaction is counted once.
- History is scanned newest to oldest in the background and cached. A wallet is labelled "Complete history" only after its first transaction is reached and every receipt was read; otherwise totals are labelled partial or incomplete.
- Public Arc Testnet RPC nodes only serve receipts for recent blocks. For older transactions use an archive-capable endpoint in `RPC_URL_Arc_Testnet`; without one, those receipts are reported as unavailable and left out of the totals.
- Very large wallets are capped at the 30,000 most recent sent transactions and labelled as such.
