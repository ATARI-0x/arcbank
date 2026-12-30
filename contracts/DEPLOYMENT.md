# Deployment process (Arc Testnet)

Nothing has been deployed. This is the process to follow once a contract is implemented and approved. It covers **Arc Testnet only**. Mainnet is not configured in this repository and is not part of this phase.

## 1. Gates before any deploy

Every contract must clear these first, in order:

1. Design doc approved by you (open "Action items" resolved).
2. Implementation matches the design doc.
3. `bun run contracts:build` is clean.
4. `bun run contracts:test` and `bun run contracts:test:ci` pass.
5. Fork checks pass: `bun run contracts:test:fork` (with Arc Foundry for USDC calls).
6. Slither shows no unresolved high or medium findings.
7. A security review of the final source, with every finding fixed or knowingly accepted by you.

## 2. Order and constructor arguments

| Order | Contract | Constructor |
| --- | --- | --- |
| 1 | `UserRegistry` | none |
| 2 | `PaymentHub` | `(usdc = 0x3600000000000000000000000000000000000000, registry = <UserRegistry address>)` |

Neither contract has an owner, so no role hand-over is needed after deploy.

## 3. Get testnet funds

Use the faucet at https://faucet.circle.com (Arc Testnet) for the deploying wallet. Gas is paid in USDC.

## 4. Deploy

### Option A: from Arc Studio chat

Ask Arc Studio to deploy the approved contract to Arc Testnet. It deploys from a shared testnet platform wallet. That is acceptable here because neither contract has an owner or admin function. Do not send funds to that wallet.

### Option B: self-deploy with your own wallet

Use an encrypted keystore, never a private key on the command line:

```bash
cast wallet import arcbank-deployer --interactive       # one time; prompts for the key
export ARC_TESTNET_RPC_URL=https://rpc.testnet.arc.io

forge create contracts/UserRegistry.sol:UserRegistry \
  --rpc-url "$ARC_TESTNET_RPC_URL" --chain 5042002 \
  --account arcbank-deployer --broadcast

forge create contracts/PaymentHub.sol:PaymentHub \
  --rpc-url "$ARC_TESTNET_RPC_URL" --chain 5042002 \
  --account arcbank-deployer --broadcast \
  --constructor-args 0x3600000000000000000000000000000000000000 <USER_REGISTRY_ADDRESS>
```

Arc enforces a 20 Gwei `maxFeePerGas` floor. If a transaction is rejected for fee reasons, pass `--gas-price` at or above it. Arc Foundry (`arc-forge`) handles Arc-specific behavior and is recommended for self-deploys.

### Deterministic addresses (optional)

`script/Create2Factory.sol` and `script/DeployCreate2.s.sol` deploy through CREATE2 for a predictable address. Only needed if one address must be shared across networks later.

## 5. Verify and sanity-check

```bash
forge verify-contract <ADDRESS> contracts/UserRegistry.sol:UserRegistry \
  --verifier blockscout --verifier-url https://explorer.testnet.arc.io/api/ --chain 5042002

cast call <PAYMENT_HUB> "usdc()(address)" --rpc-url "$ARC_TESTNET_RPC_URL"
cast call <PAYMENT_HUB> "registry()(address)" --rpc-url "$ARC_TESTNET_RPC_URL"
```

Confirm the code is at the address, constructor values are correct, and the source is verified on the explorer.

## 6. Record the deployment

- Add the addresses to `AGENTS.md` and `contracts/contract-metadata/<Name>.json`.
- Public addresses go in `.env` as `VITE_USER_REGISTRY_ADDRESS` and `VITE_PAYMENT_HUB_ADDRESS`. Never put keys or secrets in a `VITE_` variable.
- Export ABIs with `forge inspect <Contract> abi` for the frontend.
- Restart the dev server after changing `.env`.

## 7. After deploy

- Run the script-based integration tests in `contracts/test-integration/` against the live addresses.
- Wire the frontend only after you approve the first end-to-end test on testnet.
- Contracts are immutable. To change one, deploy a new version and re-point the app; keep the old address in the metadata.

## 8. Before ever considering mainnet

Mainnet involves real funds and is irreversible. It needs, at minimum: an independent professional audit, a testnet soak period with real users, a reviewed deployment plan with every address and chain setting double-checked by you, and a decision on emergency controls (see PaymentHub Action item 4). Arc Studio does not deploy to or transact on mainnet for you; you deploy from your own wallet outside it. None of that is set up in this repository.
