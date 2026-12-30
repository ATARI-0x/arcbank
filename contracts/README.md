# ArcBank smart contracts

Foundry workspace for ArcBank's onchain contracts on **Arc Testnet** (chain ID 5042002). `UserRegistry` and `PaymentHub` are implemented and tested. **Nothing is deployed**, and nothing is configured for mainnet.

## Contracts

| Contract | Purpose | Design doc |
| --- | --- | --- |
| `UserRegistry` | One shared registry: unique wallets, unique handles, registration timestamps, public profile fields | [UserRegistry-design.md](./UserRegistry-design.md) |
| `PaymentHub` | Direct USDC payments between wallets and payment requests. Non-custodial, no fees | [PaymentHub-design.md](./PaymentHub-design.md) |

Out of scope on purpose: any token, staking, yield, fees, or admin powers.

## Layout

The Foundry config is the repository's root `foundry.toml` (`src = "contracts"`), so everything under this folder is compiled.

```
foundry.toml                  root config (Arc Testnet RPC alias, ci profile)
contracts/
  UserRegistry.sol            one file per deployable contract, at this level
  PaymentHub.sol
  interfaces/                 IUserRegistry.sol, IPaymentHub.sol
  libraries/                  pure helpers (none needed yet)
  script/                     deploy scripts (Create2Factory and DeployCreate2 already provided)
  test/
    helpers/                  ArcTestBase (Arc constants, mock USDC at the real address), MockUSDC (test only)
    unit/                     unit tests per contract
    fuzz/                     fuzz and invariant suites
    fork/                     read-only checks against live Arc Testnet
    Environment.t.sol         smoke tests for this environment
  test-integration/           script-based tests against a deployed contract
  contract-metadata/          deployment records
  *-design.md                 design docs, reviewed before code is written
  out/, cache/                build output (generated)
```

Deployable contracts live at the top level of `contracts/` (not in a subfolder) so tooling finds the artifact at `contracts/out/<Name>.sol/<Name>.json`.

## Network

| Setting | Value |
| --- | --- |
| Chain | Arc Testnet |
| Chain ID | 5042002 |
| RPC | `https://rpc.testnet.arc.io` (alias `arc_testnet` in `foundry.toml`) |
| Explorer | `https://explorer.testnet.arc.io` |
| USDC (ERC-20 view, 6 decimals) | `0x3600000000000000000000000000000000000000` |
| Gas token | USDC (native view, 18 decimals) |

Arc quirks that shape the contracts: gas is paid in USDC; the native and ERC-20 USDC balances are one pool; contracts should only use the ERC-20 view and never `msg.value`; the USDC token has a blocklist; the mempool enforces a 20 Gwei `maxFeePerGas` floor.

## Commands

Run from the repository root.

| Command | What it does |
| --- | --- |
| `bun run contracts:build` | Compile (`forge build`) |
| `bun run contracts:test` | Unit and fuzz tests (fork tests skip themselves) |
| `bun run contracts:test:ci` | Same, with 1000 fuzz runs and heavier invariants (`ci` profile) |
| `bun run contracts:test:fork` | Read-only tests against live Arc Testnet (needs network) |
| `bun run contracts:fmt` | Format Solidity |

Static analysis: `slither .` from the repository root once contracts exist.

## Test infrastructure

- `ArcTestBase` is the base for all unit and fuzz tests. It places a 6-decimal `MockUSDC` at the real USDC address with `deployCodeTo`, so a contract under test uses the same constant it will use on Arc. `fundedUser(name, amount)` creates a labelled wallet holding raw USDC units.
- `MockUSDC` models only the ERC-20 view. It is test-only and is never deployed.
- Fork tests are opt-in (`RUN_FORK_TESTS=true`). Arc's USDC ERC-20 depends on native-coin precompiles that stock Foundry does not implement, so USDC calls on a fork need Arc Foundry (`arc-forge`, see the Arc docs). Those tests also need `ARC_FOUNDRY=true` and skip otherwise. Stock Foundry can still fork Arc for chain ID and block checks.

## Environment variables

None are required for build and unit tests. For deploys and forks, see [DEPLOYMENT.md](./DEPLOYMENT.md) and the root `.env.example`. Never commit a private key.

## Behavior (as implemented)

- `UserRegistry`: one permanent profile per wallet; unique lowercase handles (3 to 20 characters of `a-z`, `0-9`, `_`); the first handle change is allowed immediately, later ones once every 30 days; no deletion; no owner, admin or upgrade path; no external calls.
- `PaymentHub`: direct USDC payments (no registration needed); payment requests that require the payee to be registered; the payee can cancel; references are `bytes32` hashes; no fees, no custody (funds go straight from payer to payee using the payer's allowance), no `msg.value`, no owner, no pause, no upgrade path; reentrancy-guarded and `SafeERC20`.

## Arc-native USDC compatibility limitation

All unit, fuzz and invariant tests run against `MockUSDC` placed at the real USDC address. Arc's USDC ERC-20 depends on native-coin precompiles that stock Foundry's EVM does not implement, so real Arc USDC calls revert on a stock `forge` fork. The tests that would exercise `PaymentHub` against real Arc USDC (`test/fork/`) are written but skipped unless Arc Foundry (`arc-forge`) is installed and `RUN_FORK_TESTS=true ARC_FOUNDRY=true` are set. They have not been run. Real-USDC behavior (blocklist, allowance, gas in USDC) is therefore unverified until a testnet integration run after an approved deploy.

## Status and next step

1. Contracts implemented and tested locally. Not deployed.
2. Before an approved testnet deploy: run the fork tests with Arc Foundry, then follow [DEPLOYMENT.md](./DEPLOYMENT.md).
