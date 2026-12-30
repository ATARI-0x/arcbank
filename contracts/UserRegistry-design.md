# UserRegistry: design (Draft for review)

Sibling doc: [PaymentHub-design.md](./PaymentHub-design.md). Shared terms and the Arc/USDC notes live there.

## 1. Metadata

| Field | Value |
| --- | --- |
| Status | Implemented and tested locally (contracts/UserRegistry.sol). Not deployed. Decisions approved: handle rules, 30-day change (first change immediate), no deletion, immutable. |
| Target chain | Arc Testnet (chain ID 5042002) first; Arc Mainnet later, after independent review |
| Toolchain | Solidity 0.8.28, Foundry, EVM `cancun`, OpenZeppelin 5.6.1 |
| Reviews | [ ] Design  [ ] Security  [ ] Product |

## 2. Action items (open decisions for you)

1. Handle rules: lowercase `a-z`, `0-9`, `_`, length 3 to 20. Confirm or change.
2. Can a user delete their profile and free the handle? Proposed v1: no deletion, handle can be changed once per 30 days.
3. Should the contract be upgradeable? Proposed v1: no (immutable, see section 13).
4. Who sets badges and milestones (Phase 3)? Out of scope for this contract, see Non-goals.

## 3. Goals / Non-goals

Goals
- One shared contract; one profile per wallet; registration timestamp recorded onchain.
- Unique, human-readable handles that resolve to an address and back.
- Small public profile (display name, avatar/metadata URI) that anyone can read.
- Events that let the ArcBank backend index registrations without scanning storage.

Non-goals
- No token, points, staking, yield or fees.
- No badges, reputation or milestones in this contract. They are a later, separate contract that reads this one.
- No admin ability to edit, delete or censor a profile.
- No identity verification. A profile proves control of a wallet, nothing more.

## 4. Requirements

Functional
- F1. Any wallet can register once, for itself only.
- F2. `registeredAt` is `block.timestamp` at registration and never changes.
- F3. A handle maps to exactly one wallet at a time.
- F4. Owner of a profile can update display name and metadata URI.
- F5. Anyone can read a profile by wallet or by handle.

Security (testable assertions)
- S1. No function lets one wallet register, update or release another wallet's profile.
- S2. `handleOwner[h] == w` if and only if `profiles[w].handle == h`.
- S3. `registeredAt` is non-zero exactly when a wallet is registered, and is immutable.
- S4. Registration never reverts for a reason that depends on another user's state, except a taken handle.
- S5. No `payable` function; the contract can never hold USDC or native balance.

## 5. Actors

| Actor | Trust | Can do |
| --- | --- | --- |
| Wallet owner | Untrusted | Register, update own profile, change own handle |
| Anyone | Untrusted | Read profiles |
| Deployer | None after deploy | Nothing. No owner role exists. |
| ArcBank backend / UI | Off-chain, untrusted | Reads events and state only |

## 6. Language and runtime

Solidity 0.8.28 (checked arithmetic). EVM `cancun`. No inheritance beyond OpenZeppelin `ReentrancyGuard` is needed; the contract makes no external calls, so reentrancy is not reachable and the guard is omitted.

## 7. Execution model

All functions are atomic. No external calls, no token transfers, no callbacks. CEI is trivially satisfied.

## 8. Chain standards

No token standard. Handles are stored as `bytes32` (lowercase ASCII, right-padded). Arc specifics: `address(0)` as a target is rejected by the chain for value transfers; this contract never sends value.

## 9. Architecture

```mermaid
sequenceDiagram
  participant W as Wallet
  participant R as UserRegistry
  participant I as ArcBank backend
  W->>R: register(handle, displayName, metadataURI)
  R-->>W: emits Registered(wallet, handle, registeredAt)
  I->>R: read profileOf / addressOfHandle
  I-->>I: index Registered / ProfileUpdated events
```

Flow of funds: none. Resting-state invariant: contract balance is zero and can never be non-zero through its own functions.

Dependencies: none. `PaymentHub` will read `isRegistered(address)` (view) if you choose to require registration there.

## 10. Contract design

### Storage

| Variable | Type | Notes |
| --- | --- | --- |
| `profiles` | `mapping(address => Profile)` | |
| `handleOwner` | `mapping(bytes32 => address)` | reverse lookup, enforces uniqueness |
| `totalUsers` | `uint256` | counter, informational |

```solidity
struct Profile {
    uint64 registeredAt;      // 0 means not registered
    uint64 handleChangedAt;
    bytes32 handle;
    string displayName;       // <= 32 bytes
    string metadataURI;       // <= 128 bytes (ipfs:// or https://)
}
```

### Write functions

| Function | Caller | State | Events | Reverts |
| --- | --- | --- | --- | --- |
| `register(bytes32 handle, string displayName, string metadataURI)` | any wallet, once | creates profile, claims handle, `totalUsers++` | `Registered` | `AlreadyRegistered`, `InvalidHandle`, `HandleTaken`, `FieldTooLong` |
| `updateProfile(string displayName, string metadataURI)` | registered wallet | rewrites two fields | `ProfileUpdated` | `NotRegistered`, `FieldTooLong` |
| `changeHandle(bytes32 newHandle)` | registered wallet | releases old handle, claims new, sets `handleChangedAt` | `HandleChanged` | `NotRegistered`, `InvalidHandle`, `HandleTaken`, `HandleChangeCooldown` |

### Read functions

`profileOf(address)`, `addressOfHandle(bytes32)`, `isRegistered(address)`, `registeredAt(address)`, `totalUsers()`.

### Events

| Event | Params | Emitted |
| --- | --- | --- |
| `Registered` | `address indexed wallet, bytes32 indexed handle, uint64 registeredAt` | on register |
| `ProfileUpdated` | `address indexed wallet` | on updateProfile |
| `HandleChanged` | `address indexed wallet, bytes32 indexed oldHandle, bytes32 indexed newHandle` | on changeHandle |

Display name and URI are read from state (not logged) to keep events small. If indexing needs them, add them to the event; this is a cheap change before first deploy.

## 11. Specification tables

Not applicable: no baseline spec is implemented.

## 12. Deployment and initialization

No constructor arguments, no initializer. Deterministic address via the existing `Create2Factory` is optional and only needed if testnet and mainnet should share an address. Details in [DEPLOYMENT.md](./DEPLOYMENT.md).

## 13. Upgradeability

None proposed. Profiles are low-value data; an immutable contract removes the largest class of admin risk. Migration story: deploy `UserRegistryV2` at a new address, and let the frontend read both (V2 first). Users re-register or a one-time `migrate` read from V1 can be added in V2.

## 14. Key management

No privileged keys exist. Registration is signed by the user's own wallet in a normal transaction. No off-chain signatures, so no replay surface. Gasless registration (EIP-712) is a possible later addition.

## 15. Security considerations

| Vulnerability | Applicable | Mitigation |
| --- | --- | --- |
| Reentrancy | No | No external calls |
| Access control | Yes | Every write acts only on `msg.sender`; no roles |
| Overflow | No | 0.8.x checked; no `unchecked` |
| Unchecked external call | No | None |
| Fee-on-transfer tokens | No | No tokens |
| Signature replay | No | No signatures |
| Front-running | Yes | A visible pending `register` can have its handle taken first. Accepted; commit-reveal rejected as overkill |
| Handle squatting | Yes | One handle per wallet, 30-day change cooldown. Cannot be fully prevented by design |
| Impersonation / confusable names | Yes | Charset limited to `a-z0-9_`; UI must show the full address next to handles |
| Denial of service | No | No loops over user data |
| Delegatecall / proxy | No | Not upgradeable |
| Timestamp dependence | Low | Used only for display and a 30-day cooldown; miner skew is irrelevant |
| Approval persistence | No | No tokens |
| Centralization | None | No admin |
| Unbounded storage / griefing | Yes | Field length caps; one profile per wallet; user pays gas |

## 16. Trust model and threats

No privileged actor exists, so there is no compromised-key damage. Worst case for a user is a lost wallet, which hands the profile to the attacker. Mitigation is wallet hygiene; there is no recovery by design.

## 17. Emergency response

No pause and no rescue path. The contract holds nothing. If a defect is found, deploy a fixed version and point the app at it.

## 18. Failure scenarios

- Handle claimed between simulation and mining: transaction reverts `HandleTaken`; no state change; user retries with another handle.
- Reverted `register`: nothing stored, since execution is atomic.

## 19. Tradeoffs

| Decision | Alternative rejected | Why |
| --- | --- | --- |
| Immutable, no owner | Owner with moderation powers | Removes centralization risk and a censorship surface for v1 |
| `bytes32` handles | Free-form strings | Cheap, easy to validate, no unicode confusables |
| Self-registration only | Registration by signature or by a relayer | Simplest, no replay or sponsor logic |
| No deletion | `deleteProfile` | Avoids handle churn and reuse confusion. Revisit after review |
| Profile data in storage | Events only | Keeps the contract self-contained for other contracts to read |

## 20. Testing strategy

Foundry. Unit tests for each revert and event. Fuzz: handle validation over arbitrary `bytes32`, uniqueness across many random users. Invariant: S2 and S3 across random call sequences. Static analysis with Slither. Coverage target: 100% of branches. Run: `bun run contracts:test`, then `bun run contracts:test:ci`.

## 21. Libraries

None required for the base design. OpenZeppelin 5.6.1 is already a dependency if string utilities are wanted.

## 22. Monitoring

Index `Registered`, `HandleChanged`. Alert on abnormal registration rate (possible spam). No severity-critical alerts apply.

## 23. Stakeholders

You (product and design review). An independent auditor before any mainnet deployment.

## 26. Worked example

1. Alice calls `register("alice", "Alice", "ipfs://...")`.
2. State: `profiles[alice]` set with `registeredAt = block.timestamp`; `handleOwner["alice"] = alice`; `totalUsers = 1`.
3. Event `Registered(alice, "alice", ts)`. No funds move.
