# PaymentHub: design (Draft for review)

Sibling doc: [UserRegistry-design.md](./UserRegistry-design.md). This doc owns the shared Arc and USDC notes.

## 1. Metadata

| Field | Value |
| --- | --- |
| Status | Implemented and tested locally (contracts/PaymentHub.sol). Not deployed. Decisions approved: registration required for requests only, `bytes32` references, no pause, immutable. |
| Target chain | Arc Testnet (chain ID 5042002) first; Arc Mainnet later, after independent review |
| Toolchain | Solidity 0.8.28, Foundry, EVM `cancun`, OpenZeppelin 5.6.1 (`SafeERC20`, `ReentrancyGuard`) |
| Reviews | [ ] Design  [ ] Security  [ ] Product |

## 2. Action items (open decisions for you)

1. Must a payee be registered in `UserRegistry` to create a payment request? Proposed: yes for requests (drives registration), no for direct `pay`.
2. Reference field: `bytes32` (hash of an invoice or memo kept off-chain) or a short `string` note? Proposed: `bytes32`.
3. Should a request expire by default? Proposed: caller sets `expiresAt`, `0` means no expiry.
4. Does mainnet need an emergency pause? The contract holds no funds, so v1 has none. Revisit before mainnet.
5. Gasless payments (EIP-3009 `transferWithAuthorization`) are deferred to a later version.

## 3. Goals / Non-goals

Goals
- Pay USDC directly from one wallet to another through one contract, with an onchain event the app can index.
- Let a payee create a payment request that a payer settles in one transaction.
- Never hold user funds. Money moves payer to payee inside a single transaction.

Non-goals
- No custody, escrow, balances or withdrawals.
- No fees, no token, no staking, yield, swaps or lending.
- No admin, owner, upgrade or pause powers in v1.
- No native-USDC `msg.value` payments. Only the ERC-20 USDC interface.
- No recurring payments or streaming.

## 4. Requirements

Functional
- F1. `pay` moves exactly `amount` USDC from caller to `to` and emits `Payment`.
- F2. A registered payee can create a request for a fixed amount, optionally for one named payer, optionally with an expiry.
- F3. Only the payee can cancel an open request.
- F4. A request can be paid at most once, before expiry, by the named payer (or anyone if none is named).
- F5. Requests and payments are readable and indexable from events.

Security (testable assertions)
- S1. The contract's USDC balance is zero after every transaction.
- S2. Funds only ever move from `msg.sender` (the payer) to the request's `payee` or the chosen `to`.
- S3. A request can transition only `Open -> Paid` or `Open -> Cancelled`; never back.
- S4. `payRequest` transfers exactly `request.amount`, never more, never twice.
- S5. A failed USDC transfer (for example a blocklisted address) reverts the whole transaction and leaves the request `Open`.
- S6. No function is `payable`; no function lets any third party move another wallet's funds.

## 5. Terminology and actors

Terms: **payer** sends USDC; **payee** receives it; **request** is a payee-created invoice; **raw units** are 6-decimal USDC (1 USDC = 1,000,000).

| Actor | Trust | Can do |
| --- | --- | --- |
| Payer | Untrusted | Approve hub, call `pay` or `payRequest` |
| Payee | Untrusted | Create and cancel own requests |
| Anyone | Untrusted | Read requests; pay an open request that names no payer |
| Deployer | None after deploy | Nothing. No privileged role exists. |
| USDC contract | Trusted external | Executes `transferFrom` |
| UserRegistry | Trusted external (ours) | `isRegistered(address)` view |

## 6. Language and runtime

Solidity 0.8.28, `cancun`. `SafeERC20` for transfers even though USDC returns `true`, so a future token swap cannot silently fail. `ReentrancyGuard` on all state-changing entry points as defence in depth.

## 7. Execution model

Atomic. The only external call is `USDC.transferFrom`. CEI: validate, set request status to `Paid`, then transfer, then emit.

## 8. Chain standards: Arc and USDC

- USDC is both the native gas token (18 decimals) and an ERC-20 interface at `0x3600000000000000000000000000000000000000` (6 decimals). PaymentHub uses only the ERC-20 view and never reads or sends native value.
- The constructor asserts `decimals() == 6` on the USDC address it is given, so a wrong address fails at deploy.
- Arc USDC enforces a blocklist. A transfer involving a blocked address reverts. On Arc, blocklist reverts can consume gas without a receipt, so the UI must preflight with `eth_call`.
- Payers pay gas in the same USDC, so the UI must keep a small gas reserve beyond the payment amount.
- `address(0)` recipients are rejected by `pay` and by request creation.
- Users must approve the hub first. Approve the exact amount, not unlimited.

## 9. Architecture

```mermaid
sequenceDiagram
  participant Payee
  participant Hub as PaymentHub
  participant Payer
  participant USDC
  Payee->>Hub: createRequest(payer, amount, expiresAt, ref)
  Hub-->>Payee: RequestCreated(id, ...)
  Payer->>USDC: approve(Hub, amount)
  Payer->>Hub: payRequest(id)
  Hub->>USDC: transferFrom(Payer, Payee, amount)
  Hub-->>Payer: RequestPaid(id) + Payment(...)
```

| Step | Who moves what | Invariant |
| --- | --- | --- |
| `pay` | USDC: caller to `to` via hub allowance | Hub balance unchanged (zero) |
| `payRequest` | USDC: caller to payee via hub allowance | Request status `Open` before, `Paid` after, amount exact |
| `createRequest` / `cancelRequest` | none | No funds involved |

Resting-state invariant: hub holds no USDC. Funds sent directly to the hub address are not recoverable (no rescue role in v1). The app must never encourage that.

Dependencies: USDC (fixed address, passed to the constructor), UserRegistry (immutable address, optional per Action item 1).

## 10. Contract design

### Roles

None. There is no owner.

### Storage

| Variable | Type |
| --- | --- |
| `usdc` | `immutable IERC20` |
| `registry` | `immutable IUserRegistry` |
| `nextRequestId` | `uint256`, starts at 1 |
| `requests` | `mapping(uint256 => Request)` |

```solidity
enum Status { None, Open, Paid, Cancelled }

struct Request {
    address payee;
    uint128 amount;       // raw 6-decimal units
    address payer;        // address(0) means anyone may pay
    uint64 expiresAt;     // 0 means no expiry
    uint64 createdAt;
    Status status;
    bytes32 reference;
}
```

### Write functions

| Function | Caller | State | Events | Reverts |
| --- | --- | --- | --- | --- |
| `pay(address to, uint256 amount, bytes32 reference)` | any | none (transfer only) | `Payment(requestId = 0)` | `ZeroAmount`, `InvalidRecipient` (zero address, the hub, the USDC token), `SelfPayment`, USDC revert |
| `createRequest(address payer, uint256 amount, uint64 expiresAt, bytes32 reference) returns (uint256 id)` | registered payee | new request `Open` | `RequestCreated` | `NotRegistered`, `ZeroAmount`, `AmountTooLarge`, `InvalidExpiry`, `SelfPayment` (payer == caller), `InvalidRecipient` (payer is the hub or USDC token) |
| `payRequest(uint256 id)` | the named payer, or anyone if none named | status -> `Paid`, then transfer | `RequestPaid`, `Payment` | `RequestNotOpen`, `RequestExpired`, `NotDesignatedPayer`, `SelfPayment`, USDC revert |
| `cancelRequest(uint256 id)` | the request's payee | status -> `Cancelled` | `RequestCancelled` | `NotPayee`, `RequestNotOpen` |

`payRequest` pseudocode:

```
r = requests[id]
require r.status == Open
require r.expiresAt == 0 || block.timestamp <= r.expiresAt
require r.payer == 0 || r.payer == msg.sender
require msg.sender != r.payee
r.status = Paid                      // effect before interaction
usdc.safeTransferFrom(msg.sender, r.payee, r.amount)
emit RequestPaid(id, msg.sender, r.payee, r.amount)
emit Payment(msg.sender, r.payee, r.amount, r.reference, id)
```

### Read functions

`getRequest(uint256)`, `nextRequestId()`, `usdc()`, `registry()`.

### Events

| Event | Params | When |
| --- | --- | --- |
| `Payment` | `address indexed from, address indexed to, uint256 amount, bytes32 reference, uint256 indexed requestId` | every settled payment |
| `RequestCreated` | `uint256 indexed id, address indexed payee, address indexed payer, uint256 amount, uint64 expiresAt, bytes32 reference` | creation |
| `RequestPaid` | `uint256 indexed id, address indexed payer, address indexed payee, uint256 amount` | settlement |
| `RequestCancelled` | `uint256 indexed id, address indexed payee` | cancel |

## 11. Specification tables

Not applicable: no baseline spec is implemented.

## 12. Deployment and initialization

Constructor: `(address usdc, address registry)`; reverts for zero addresses, addresses without code, or a USDC whose `decimals()` is not 6. Deploy `UserRegistry` first, then `PaymentHub` with its address. No post-deploy initialization and no keys to hand over. Full runbook in [DEPLOYMENT.md](./DEPLOYMENT.md).

## 13. Upgradeability

None proposed. Because the hub holds no funds and has no admin, replacing it is low risk: deploy a new hub, point the app at it, old requests stay settleable on the old one. State the cutover in the UI so users do not pay against a retired hub.

## 14. Key management and signing

No privileged keys. No off-chain signatures in v1, so no replay surface. When EIP-3009 is added later it must carry nonce, deadline, domain separator and chain ID.

## 15. Security considerations

| Vulnerability | Applicable | Mitigation |
| --- | --- | --- |
| Reentrancy | Yes, one external call | CEI, status set before transfer, `nonReentrant` |
| Access control | Yes | Payee-only cancel; payer check; no roles to compromise |
| Integer overflow | No | 0.8.x checked; amount capped at `uint128` |
| Unchecked external call | Yes | `SafeERC20` |
| Fee-on-transfer / rebasing | Constructor-pinned USDC, not applicable | `decimals()` check at deploy; USDC has no fee |
| Signature replay | No | No signatures in v1 |
| Front-running | Low | Request amount, payee and payer are fixed at creation. A payee cancelling just before a payer pays makes the payer's transaction revert with no loss |
| Flash-loan / oracle | No | No prices |
| Denial of service | Low | No loops over user data |
| Delegatecall / proxy | No | Immutable |
| Timestamp dependence | Low | Used only for expiry; seconds of skew are acceptable |
| Approval persistence | Yes | UI requests exact-amount approvals only; contract cannot pull more than the caller's call specifies |
| Blocklisted address | Yes | Whole transaction reverts, request stays `Open`; UI preflights |
| Phishing via fake requests | Yes | A payee can name any amount. The UI must show payee address, amount and reference before the approve step. Requests naming a payer only appear for that payer |
| Funds sent directly to hub | Yes | Unrecoverable in v1. Documented; no deposit path exists |
| Centralization | None | No admin |

## 16. Trust model and threats

No privileged actor. Worst-case user loss is bounded by the allowance they set and the amount they sign for. A compromised payee wallet can create requests but cannot take funds without a payer's own transaction.

## 17. Emergency response

No pause, no rescue. If a defect is found: stop the UI from routing to the hub, tell users to revoke their USDC allowance to it, deploy a fixed hub. Because no balance is ever held, the contract cannot be drained.

## 18. Failure scenarios

- USDC transfer reverts (insufficient balance, allowance or blocklist): whole transaction reverts, request stays `Open`.
- Request expires while a payment is pending: revert `RequestExpired`, no funds move.
- Two payers race an open request: first mined wins, second reverts `RequestNotOpen`.

## 19. Tradeoffs

| Decision | Rejected alternative | Why |
| --- | --- | --- |
| Pull payments via allowance | Deposit-then-withdraw balances | Nothing to custody, nothing to drain |
| No fees, no owner | Protocol fee and treasury | Out of scope; avoids a privileged role and financial complexity |
| `bytes32` reference | On-chain string memo | Cheaper, no unbounded input, keeps details off-chain |
| Sequential request IDs | Hash-derived IDs | Simple indexing; IDs are not secrets |
| ERC-20 view only | Native `msg.value` payments | Avoids the 18 vs 6 decimal trap and mixed accounting |
| Immutable | UUPS proxy | No funds held, so upgrade power costs more risk than it removes |

## 20. Testing strategy

Foundry with the mock USDC placed at the real USDC address (`ArcTestBase`). Unit tests for every revert and event. Fuzz: random amounts and payers, assert hub balance zero (S1) and exact transfer (S4). Invariant: request status machine (S3) and S1 across random call sequences. Fork test against Arc Testnet USDC for allowance and blocklist behavior. Slither before deploy. Coverage target: 100% branches. Commands: `bun run contracts:test`, `bun run contracts:test:ci`, `bun run contracts:test:fork`.

## 21. Libraries

| Library | Version | Dependency already? | Why |
| --- | --- | --- | --- |
| OpenZeppelin Contracts | 5.6.1 | Yes | `SafeERC20`, `ReentrancyGuard`; audited |

## 22. Monitoring

Index `Payment`, `RequestCreated`, `RequestPaid`, `RequestCancelled`. Alert on any `Payment` above an agreed size and on a spike of failed transactions (blocklist or allowance errors).

## 23. Stakeholders

You (product and design review). An independent auditor before any mainnet deployment.

## 26. Worked example

1. Bob (registered) calls `createRequest(alice, 12_500_000, 0, ref)`: request 1, 12.5 USDC, only Alice may pay.
2. Alice calls `USDC.approve(hub, 12_500_000)`.
3. Alice calls `payRequest(1)`: status `Paid`, USDC moves Alice to Bob, events `RequestPaid` and `Payment`.
4. Hub USDC balance is zero. Alice's allowance is back to zero.
