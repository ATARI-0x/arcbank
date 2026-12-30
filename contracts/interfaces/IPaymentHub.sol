// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IUserRegistry} from "./IUserRegistry.sol";

/// @title IPaymentHub
/// @notice Non-custodial USDC payments and payment requests for Arc Testnet (chain ID 5042002).
/// @dev Uses only the 6-decimal ERC-20 USDC interface. USDC is also Arc's gas token;
/// users must retain a gas reserve and approve the exact payment amount to the hub.
/// Never send USDC directly to the hub: such funds are unrecoverable. Transfers go
/// directly from the caller to the payee. Arc USDC blocklist reverts bubble up.
/// References are opaque off-chain content hashes; their contents are not validated.
interface IPaymentHub {
    /// @notice Lifecycle of a payment request.
    /// @dev None denotes an unknown ID. Open may become Paid or Cancelled;
    /// neither terminal status can change. Expiry does not change the stored status.
    enum Status {
        None,
        Open,
        Paid,
        Cancelled
    }

    /// @notice Immutable request terms together with the current settlement status.
    /// @param payee Wallet that created the request and receives payment.
    /// @param amount Requested amount in raw 6-decimal USDC units.
    /// @param payer Designated payer, or zero to permit anyone except the payee.
    /// @param expiresAt Last valid payment timestamp, inclusive; zero means no expiry.
    /// @param createdAt Timestamp at which the request was created.
    /// @param status Current lifecycle status; None for unknown IDs.
    /// @param referenceHash Opaque hash of an off-chain invoice or note.
    struct Request {
        address payee;
        uint128 amount;
        address payer;
        uint64 expiresAt;
        uint64 createdAt;
        Status status;
        bytes32 referenceHash;
    }

    /// @notice A constructor dependency is the zero address.
    error ZeroAddress();
    /// @notice A constructor dependency has no deployed code.
    error NotAContract();
    /// @notice The supplied USDC contract does not report exactly six decimals.
    error InvalidUsdcDecimals();
    /// @notice A payment or request amount is zero.
    error ZeroAmount();
    /// @notice A request amount exceeds the uint128 storage limit.
    error AmountTooLarge();
    /// @notice A recipient is invalid, or a designated payer is the hub or USDC contract.
    error InvalidRecipient();
    /// @notice The payer and payee would be the same wallet.
    error SelfPayment();
    /// @notice The request creator is not registered in UserRegistry.
    error NotRegistered();
    /// @notice A nonzero request expiry is not strictly in the future at creation.
    error InvalidExpiry();
    /// @notice The request is not Open, including when the ID is unknown.
    error RequestNotOpen();
    /// @notice The current timestamp is strictly later than the nonzero expiry.
    error RequestExpired();
    /// @notice The caller is not the request's designated payer.
    error NotDesignatedPayer();
    /// @notice The caller is not the request's payee.
    error NotPayee();

    /// @notice A direct or request-based payment was successfully transferred.
    /// @param from Caller whose allowance funded the payment.
    /// @param to Recipient of the USDC.
    /// @param amount Amount transferred in raw USDC units.
    /// @param referenceHash Opaque hash of an off-chain invoice or note.
    /// @param requestId Settled request ID, or zero for a direct payment.
    event Payment(
        address indexed from,
        address indexed to,
        uint256 amount,
        bytes32 referenceHash,
        uint256 indexed requestId
    );

    /// @notice A registered payee created an Open payment request.
    /// @param id Newly allocated request ID.
    /// @param payee Request creator and payment recipient.
    /// @param payer Designated payer, or zero for an open-to-anyone request.
    /// @param amount Amount requested in raw USDC units.
    /// @param expiresAt Last valid payment timestamp, inclusive; zero means no expiry.
    /// @param referenceHash Opaque hash of an off-chain invoice or note.
    event RequestCreated(
        uint256 indexed id,
        address indexed payee,
        address indexed payer,
        uint256 amount,
        uint64 expiresAt,
        bytes32 referenceHash
    );

    /// @notice A request was settled successfully.
    /// @param id Settled request ID.
    /// @param payer Caller that funded the payment.
    /// @param payee Recipient of the payment.
    /// @param amount Amount transferred in raw USDC units.
    event RequestPaid(uint256 indexed id, address indexed payer, address indexed payee, uint256 amount);

    /// @notice An Open request was cancelled by its payee.
    /// @param id Cancelled request ID.
    /// @param payee Request creator that cancelled it.
    event RequestCancelled(uint256 indexed id, address indexed payee);

    /// @notice Pay USDC directly from the caller to a recipient, without registration.
    /// @dev Approve the exact amount first. Reverts with ZeroAmount, InvalidRecipient
    /// for zero, hub, or USDC recipients, or SelfPayment. SafeERC20 and USDC errors,
    /// including Arc blocklist reverts, propagate. Emits Payment with requestId zero.
    /// @param to Recipient wallet, distinct from the caller, hub, zero, and USDC.
    /// @param amount Positive amount in raw 6-decimal USDC units.
    /// @param referenceHash Opaque hash of an off-chain invoice or note.
    function pay(address to, uint256 amount, bytes32 referenceHash) external;

    /// @notice Create a payment request with the registered caller as payee.
    /// @dev No funds move. Reverts with NotRegistered, ZeroAmount, AmountTooLarge,
    /// SelfPayment, InvalidRecipient for a hub or USDC payer, or InvalidExpiry.
    /// Neither a designated payer nor a future settling payer needs registration.
    /// @param payer Designated payer, or zero to permit anyone except the payee.
    /// @param amount Positive raw USDC amount, at most type(uint128).max.
    /// @param expiresAt Future expiry timestamp, or zero for no expiry.
    /// @param referenceHash Opaque hash of an off-chain invoice or note.
    /// @return id Newly allocated request ID, starting at one.
    function createRequest(address payer, uint256 amount, uint64 expiresAt, bytes32 referenceHash)
        external
        returns (uint256 id);

    /// @notice Settle an Open request directly from the caller to its payee.
    /// @dev Approve the exact requested amount first. Reverts with RequestNotOpen,
    /// RequestExpired, NotDesignatedPayer, or SelfPayment. Payment at expiresAt is
    /// allowed. Status becomes Paid before transfer; any transfer failure, including
    /// an Arc USDC blocklist revert, bubbles up and rolls the status back to Open.
    /// Emits RequestPaid followed by Payment. No registration check is performed.
    /// @param id Request ID to settle.
    function payRequest(uint256 id) external;

    /// @notice Cancel the caller's Open request without moving funds.
    /// @dev Checks NotPayee before RequestNotOpen. Expired-but-Open requests may
    /// be cancelled. Registration is not checked again.
    /// @param id Request ID to cancel.
    function cancelRequest(uint256 id) external;

    /// @notice Read all stored fields of a request.
    /// @param id Request ID to query.
    /// @return request Stored request, or all zero fields with Status.None if unknown.
    function getRequest(uint256 id) external view returns (Request memory request);

    /// @notice Read the next request ID to be allocated.
    /// @return id Next ID, initially one.
    function nextRequestId() external view returns (uint256 id);

    /// @notice Read the immutable ERC-20 USDC dependency.
    /// @return token Configured six-decimal USDC contract.
    function usdc() external view returns (IERC20 token);

    /// @notice Read the immutable registration dependency.
    /// @return userRegistry Registry queried only through isRegistered(address).
    function registry() external view returns (IUserRegistry userRegistry);
}
