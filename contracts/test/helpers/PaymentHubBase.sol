// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ArcTestBase} from "./ArcTestBase.sol";
import {PaymentHub} from "../../PaymentHub.sol";
import {UserRegistry} from "../../UserRegistry.sol";
import {IPaymentHub} from "../../interfaces/IPaymentHub.sol";

/// @notice Shared fixture: mock USDC at the Arc address, real UserRegistry, PaymentHub, labelled actors.
/// Contains no test functions (every category file inherits it).
abstract contract PaymentHubBase is ArcTestBase {
    uint256 internal constant T0 = 1_700_000_000;
    bytes32 internal constant REF = keccak256("invoice-1");

    PaymentHub internal hub;
    UserRegistry internal registry;

    address internal payee = makeAddr("payee"); // registered
    address internal payer = makeAddr("payer"); // unregistered, funded
    address internal stranger = makeAddr("stranger"); // unregistered, funded
    address internal attacker = makeAddr("attacker");
    address internal recipient = makeAddr("recipient"); // unregistered

    function setUp() public virtual override {
        super.setUp();
        vm.warp(T0);
        registry = new UserRegistry();
        hub = new PaymentHub(ARC_USDC, address(registry));
        _register(payee, "payee_one");
        usdc.mint(payer, 1_000 * ONE_USDC);
        usdc.mint(stranger, 1_000 * ONE_USDC);
    }

    function _register(address who, bytes32 handle) internal {
        vm.prank(who);
        registry.register(handle, "Name", "ipfs://meta");
    }

    /// @dev Mint `amount` to `who` and approve exactly `amount` to the hub.
    function _fundAndApprove(address who, uint256 amount) internal {
        usdc.mint(who, amount);
        vm.prank(who);
        usdc.approve(address(hub), amount);
    }

    function _approve(address who, uint256 amount) internal {
        vm.prank(who);
        usdc.approve(address(hub), amount);
    }

    /// @dev Create a request as `payee`.
    function _create(address payer_, uint256 amount, uint64 expiresAt) internal returns (uint256 id) {
        vm.prank(payee);
        id = hub.createRequest(payer_, amount, expiresAt, REF);
    }

    function _status(uint256 id) internal view returns (IPaymentHub.Status) {
        return hub.getRequest(id).status;
    }
}
