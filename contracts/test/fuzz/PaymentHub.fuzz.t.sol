// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {console2} from "forge-std/console2.sol";
import {PaymentHubBase} from "../helpers/PaymentHubBase.sol";
import {PaymentHubHandler} from "../helpers/PaymentHubHandler.sol";
import {IPaymentHub} from "../../interfaces/IPaymentHub.sol";

/// @notice Stateless fuzz tests for PaymentHub.
contract PaymentHubFuzzTest is PaymentHubBase {
    /// @dev Plain EOA-like addresses only: skip zero/precompile range and system contracts used by the test.
    function _plain(address a) internal view returns (bool) {
        return uint160(a) > 0xffff && a != address(hub) && a != ARC_USDC && a != address(registry)
            && a != address(vm) && a != address(this) && a.code.length == 0;
    }

    // S1: exact balance deltas, hub balance 0 after pay.
    function testFuzz_Pay_ExactDeltasAndHubEmpty(address from, address to, uint256 amount, bytes32 ref) public {
        vm.assume(_plain(from) && _plain(to) && from != to);
        amount = bound(amount, 1, type(uint128).max);
        usdc.mint(from, amount);
        uint256 extra = bound(uint256(ref), 0, 1e12);
        usdc.mint(from, extra);
        _approve(from, amount + 7);
        uint256 fb = usdc.balanceOf(from);
        uint256 tb = usdc.balanceOf(to);

        vm.expectEmit(true, true, true, true, address(hub));
        emit IPaymentHub.Payment(from, to, amount, ref, 0);
        vm.prank(from);
        hub.pay(to, amount, ref);

        assertEq(usdc.balanceOf(from), fb - amount);
        assertEq(usdc.balanceOf(to), tb + amount);
        assertEq(usdc.balanceOf(address(hub)), 0);
        assertEq(usdc.allowance(from, address(hub)), 7);
    }

    function testFuzz_Pay_RevertsWithoutEnoughAllowance(address from, address to, uint256 amount, uint256 approved)
        public
    {
        vm.assume(_plain(from) && _plain(to) && from != to);
        amount = bound(amount, 1, type(uint128).max);
        approved = bound(approved, 0, amount - 1);
        usdc.mint(from, amount);
        _approve(from, approved);
        vm.prank(from);
        vm.expectRevert();
        hub.pay(to, amount, REF);
        assertEq(usdc.balanceOf(from), amount);
        assertEq(usdc.balanceOf(to), 0);
    }

    // Designated or open requests: exact deltas, Paid status, hub empty.
    function testFuzz_PayRequest_ExactDeltas(address from, uint256 amount, bool designated, uint8 delayRaw) public {
        vm.assume(_plain(from) && from != payee);
        amount = bound(amount, 1, type(uint128).max);
        uint64 exp = uint64(block.timestamp + 1 hours);
        uint256 id = _create(designated ? from : address(0), amount, exp);
        usdc.mint(from, amount);
        _approve(from, amount);
        vm.warp(block.timestamp + bound(delayRaw, 0, 1 hours)); // always <= expiry
        uint256 fb = usdc.balanceOf(from);
        uint256 pb = usdc.balanceOf(payee);

        vm.prank(from);
        hub.payRequest(id);

        assertEq(usdc.balanceOf(from), fb - amount);
        assertEq(usdc.balanceOf(payee), pb + amount);
        assertEq(usdc.balanceOf(address(hub)), 0);
        assertEq(uint8(_status(id)), uint8(IPaymentHub.Status.Paid));
        assertEq(usdc.allowance(from, address(hub)), 0);
    }

    // Anyone other than the designated payer is rejected and nothing moves.
    function testFuzz_PayRequest_NonDesignatedRejected(address designated, address caller, uint256 amount) public {
        vm.assume(_plain(designated) && _plain(caller) && designated != caller);
        amount = bound(amount, 1, type(uint128).max);
        uint256 id = _create(designated, amount, 0);
        usdc.mint(caller, amount);
        _approve(caller, amount);
        vm.prank(caller);
        vm.expectRevert(IPaymentHub.NotDesignatedPayer.selector);
        hub.payRequest(id);
        assertEq(usdc.balanceOf(caller), amount);
        assertEq(uint8(_status(id)), uint8(IPaymentHub.Status.Open));
    }

    // Expiry boundary: payable iff block.timestamp <= expiresAt.
    function testFuzz_ExpiryBoundary(uint256 lifetime, uint256 warpTo) public {
        lifetime = bound(lifetime, 1, 365 days);
        uint64 exp = uint64(block.timestamp + lifetime);
        uint256 id = _create(payer, 5, exp);
        _approve(payer, 5);
        warpTo = bound(warpTo, block.timestamp, uint256(exp) + 1000);
        vm.warp(warpTo);

        vm.prank(payer);
        if (warpTo > exp) {
            vm.expectRevert(IPaymentHub.RequestExpired.selector);
            hub.payRequest(id);
            assertEq(uint8(_status(id)), uint8(IPaymentHub.Status.Open));
        } else {
            hub.payRequest(id);
            assertEq(uint8(_status(id)), uint8(IPaymentHub.Status.Paid));
        }
    }

    // createRequest expiry validation: 0 or strictly in the future.
    function testFuzz_CreateRequest_ExpiryValidation(uint64 expiresAt) public {
        vm.prank(payee);
        if (expiresAt != 0 && expiresAt <= block.timestamp) {
            vm.expectRevert(IPaymentHub.InvalidExpiry.selector);
            hub.createRequest(payer, 1, expiresAt, REF);
        } else {
            uint256 id = hub.createRequest(payer, 1, expiresAt, REF);
            assertEq(uint256(hub.getRequest(id).expiresAt), uint256(expiresAt));
        }
    }

    // A stored request amount never exceeds uint128 and always equals the requested amount.
    function testFuzz_RequestAmountNeverExceedsUint128(uint256 amount) public {
        vm.prank(payee);
        if (amount == 0) {
            vm.expectRevert(IPaymentHub.ZeroAmount.selector);
            hub.createRequest(payer, amount, 0, REF);
        } else if (amount > type(uint128).max) {
            vm.expectRevert(IPaymentHub.AmountTooLarge.selector);
            hub.createRequest(payer, amount, 0, REF);
            assertEq(hub.nextRequestId(), 1);
        } else {
            uint256 id = hub.createRequest(payer, amount, 0, REF);
            assertEq(uint256(hub.getRequest(id).amount), amount);
            assertLe(uint256(hub.getRequest(id).amount), type(uint128).max);
        }
    }

    // Ids are sequential and each request keeps its own terms.
    function testFuzz_SequentialIds(uint8 count, uint256 amountSeed) public {
        count = uint8(bound(count, 1, 30));
        for (uint256 i = 1; i <= count; i++) {
            uint256 amt = bound(uint256(keccak256(abi.encode(amountSeed, i))), 1, type(uint128).max);
            uint256 id = _create(address(0), amt, 0);
            assertEq(id, i);
            assertEq(uint256(hub.getRequest(id).amount), amt);
        }
        assertEq(hub.nextRequestId(), uint256(count) + 1);
    }

    // Only the payee may cancel.
    function testFuzz_CancelOnlyPayee(address caller) public {
        vm.assume(caller != payee);
        uint256 id = _create(payer, 1, 0);
        vm.prank(caller);
        vm.expectRevert(IPaymentHub.NotPayee.selector);
        hub.cancelRequest(id);
        assertEq(uint8(_status(id)), uint8(IPaymentHub.Status.Open));
    }
}

/// @notice Handler-based invariant tests for PaymentHub.
contract PaymentHubInvariantTest is PaymentHubBase {
    PaymentHubHandler internal handler;

    function setUp() public override {
        super.setUp();
        handler = new PaymentHubHandler(hub, registry, usdc);
        targetContract(address(handler));
    }

    /// Coverage sanity: log how many of each action actually succeeded.
    function afterInvariant() public view {
        console2.log("created", handler.createdCount());
        console2.log("directPayOk", handler.directPayOk());
        console2.log("payRequestOk", handler.payRequestOk());
        console2.log("cancelOk", handler.cancelOk());
    }

    /// Hub never holds USDC (non-custodial).
    function invariant_HubUsdcBalanceZero() public view {
        assertEq(usdc.balanceOf(address(hub)), 0);
    }

    /// Hub never holds ETH, and no ETH send ever succeeded.
    function invariant_HubEthBalanceZero() public view {
        assertEq(address(hub).balance, 0);
        assertFalse(handler.ethAccepted());
    }

    /// No USDC created or destroyed: Σ actor balances (+ hub) == minted supply.
    function invariant_BalancesConserved() public view {
        uint256 sum = usdc.balanceOf(address(hub));
        for (uint256 i = 0; i < 4; i++) {
            sum += usdc.balanceOf(handler.actors(i));
        }
        assertEq(sum, handler.totalMinted());
        assertEq(usdc.totalSupply(), handler.totalMinted() + usdc.balanceOf(payer) + usdc.balanceOf(stranger));
    }

    /// Every transfer matched its exact amount on both sides.
    function invariant_ExactBalanceDeltas() public view {
        assertFalse(handler.badDelta());
    }

    /// Status machine: None->Open->Paid or Open->Cancelled only; ids sequential.
    function invariant_RequestLifecycleMonotonic() public view {
        assertFalse(handler.badTransition());
        assertEq(hub.nextRequestId(), handler.createdCount() + 1);
    }

    /// Each Paid request produced exactly one Payment event with its id; non-paid ones produced none.
    function invariant_PaidRequestsHaveExactlyOnePaymentEvent() public view {
        uint256 n = hub.nextRequestId() - 1;
        for (uint256 id = 1; id <= n; id++) {
            uint256 expected = _status(id) == IPaymentHub.Status.Paid ? 1 : 0;
            assertEq(handler.paymentEvents(id), expected);
        }
        assertFalse(handler.badEvent());
    }

    /// One id-0 Payment event per successful direct pay().
    function invariant_DirectPaymentsEmitOnePaymentEach() public view {
        assertEq(handler.directPaymentEvents(), handler.directPayOk());
    }
}
