// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IUserRegistry} from "./interfaces/IUserRegistry.sol";
import {IPaymentHub} from "./interfaces/IPaymentHub.sol";

/// @title PaymentHub
/// @notice Non-custodial USDC payments and requests for Arc Testnet (chain ID 5042002).
/// @dev Uses only the six-decimal ERC-20 USDC interface; USDC is also Arc's gas token.
/// Users must approve the exact payment amount and retain USDC for transaction gas.
/// Every payment moves funds directly from the caller to the recipient in one transaction.
/// Never send USDC directly to this hub: such funds are unrecoverable. There are no
/// deposits, withdrawals, rescue powers, privileged roles, fees, or upgrade mechanisms.
/// Arc USDC blocklist reverts bubble up. References are opaque off-chain content hashes.
contract PaymentHub is IPaymentHub, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @inheritdoc IPaymentHub
    IERC20 public immutable override usdc;

    /// @inheritdoc IPaymentHub
    IUserRegistry public immutable override registry;

    /// @inheritdoc IPaymentHub
    uint256 public override nextRequestId = 1;

    /// @notice Requests indexed by their sequential IDs.
    /// @dev Unknown IDs contain zero fields and Status.None; only status is mutable.
    mapping(uint256 => Request) private requests;

    /// @notice Bind the hub permanently to USDC and the user registry.
    /// @dev Reverts with ZeroAddress for a zero dependency, NotAContract for a
    /// dependency without code, or InvalidUsdcDecimals when decimals() is not six.
    /// Errors from the decimals() call propagate. No privileged deployer rights exist.
    /// @param usdc_ Six-decimal ERC-20 USDC contract; Arc Testnet exposes this at
    /// 0x3600000000000000000000000000000000000000.
    /// @param registry_ UserRegistry contract used only for isRegistered(address).
    constructor(address usdc_, address registry_) {
        if (usdc_ == address(0) || registry_ == address(0)) revert ZeroAddress();
        if (usdc_.code.length == 0 || registry_.code.length == 0) revert NotAContract();
        if (IERC20Metadata(usdc_).decimals() != 6) revert InvalidUsdcDecimals();

        usdc = IERC20(usdc_);
        registry = IUserRegistry(registry_);
    }

    /// @inheritdoc IPaymentHub
    function pay(address to, uint256 amount, bytes32 referenceHash) external override nonReentrant {
        if (amount == 0) revert ZeroAmount();
        if (to == address(0) || to == address(this) || to == address(usdc)) {
            revert InvalidRecipient();
        }
        if (to == msg.sender) revert SelfPayment();

        usdc.safeTransferFrom(msg.sender, to, amount);

        emit Payment(msg.sender, to, amount, referenceHash, 0);
    }

    /// @inheritdoc IPaymentHub
    function createRequest(address payer, uint256 amount, uint64 expiresAt, bytes32 referenceHash)
        external
        override
        returns (uint256 id)
    {
        if (!registry.isRegistered(msg.sender)) revert NotRegistered();
        if (amount == 0) revert ZeroAmount();
        if (amount > type(uint128).max) revert AmountTooLarge();
        if (payer == msg.sender) revert SelfPayment();
        if (payer == address(this) || payer == address(usdc)) revert InvalidRecipient();
        if (expiresAt != 0 && expiresAt <= block.timestamp) revert InvalidExpiry();

        id = nextRequestId++;
        requests[id] = Request({
            payee: msg.sender,
            amount: uint128(amount),
            payer: payer,
            expiresAt: expiresAt,
            createdAt: uint64(block.timestamp),
            status: Status.Open,
            referenceHash: referenceHash
        });

        emit RequestCreated(id, msg.sender, payer, amount, expiresAt, referenceHash);
    }

    /// @inheritdoc IPaymentHub
    function payRequest(uint256 id) external override nonReentrant {
        Request storage request = requests[id];
        if (request.status != Status.Open) revert RequestNotOpen();
        if (request.expiresAt != 0 && block.timestamp > request.expiresAt) revert RequestExpired();
        if (request.payer != address(0) && msg.sender != request.payer) revert NotDesignatedPayer();
        if (msg.sender == request.payee) revert SelfPayment();

        request.status = Status.Paid;
        usdc.safeTransferFrom(msg.sender, request.payee, request.amount);

        emit RequestPaid(id, msg.sender, request.payee, request.amount);
        emit Payment(msg.sender, request.payee, request.amount, request.referenceHash, id);
    }

    /// @inheritdoc IPaymentHub
    function cancelRequest(uint256 id) external override {
        Request storage request = requests[id];
        if (msg.sender != request.payee) revert NotPayee();
        if (request.status != Status.Open) revert RequestNotOpen();

        request.status = Status.Cancelled;

        emit RequestCancelled(id, request.payee);
    }

    /// @inheritdoc IPaymentHub
    function getRequest(uint256 id) external view override returns (Request memory request) {
        return requests[id];
    }
}
