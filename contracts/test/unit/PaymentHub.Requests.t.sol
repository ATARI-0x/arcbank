// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {PaymentHubBase} from "../helpers/PaymentHubBase.sol";
import {IPaymentHub} from "../../interfaces/IPaymentHub.sol";

/// @notice Unit tests: payRequest, cancelRequest, and "nobody can move someone else's funds".
contract PaymentHubRequestsTest is PaymentHubBase {
    uint256 internal constant AMT = 25 * 1e6;

    // ------------------------------------------------------------- payRequest

    function test_PayRequest_DesignatedPayerSucceeds() public {
        uint256 id = _create(payer, AMT, 0);
        _approve(payer, AMT);
        uint256 payerBefore = usdc.balanceOf(payer);

        vm.prank(payer);
        hub.payRequest(id);

        assertEq(usdc.balanceOf(payer), payerBefore - AMT);
        assertEq(usdc.balanceOf(payee), AMT);
        assertEq(usdc.balanceOf(address(hub)), 0);
        assertEq(uint8(_status(id)), uint8(IPaymentHub.Status.Paid));
        assertEq(usdc.allowance(payer, address(hub)), 0);
    }

    function test_PayRequest_AnyonePaysWhenPayerZero() public {
        uint256 id = _create(address(0), AMT, 0);
        _approve(stranger, AMT);
        vm.prank(stranger);
        hub.payRequest(id);
        assertEq(usdc.balanceOf(payee), AMT);
        assertEq(uint8(_status(id)), uint8(IPaymentHub.Status.Paid));
    }

    function test_PayRequest_EmitsRequestPaidThenPayment() public {
        uint256 id = _create(payer, AMT, 0);
        _approve(payer, AMT);

        vm.expectEmit(true, true, true, true, address(hub));
        emit IPaymentHub.RequestPaid(id, payer, payee, AMT);
        vm.expectEmit(true, true, true, true, address(hub));
        emit IPaymentHub.Payment(payer, payee, AMT, REF, id);
        vm.prank(payer);
        hub.payRequest(id);
    }

    function test_PayRequest_DoublePayReverts() public {
        uint256 id = _create(address(0), AMT, 0);
        _approve(payer, 2 * AMT);
        vm.startPrank(payer);
        hub.payRequest(id);
        vm.expectRevert(IPaymentHub.RequestNotOpen.selector);
        hub.payRequest(id);
        vm.stopPrank();
        assertEq(usdc.balanceOf(payee), AMT);
    }

    function test_PayRequest_NonexistentIdReverts() public {
        _approve(payer, AMT);
        vm.startPrank(payer);
        vm.expectRevert(IPaymentHub.RequestNotOpen.selector);
        hub.payRequest(0);
        vm.expectRevert(IPaymentHub.RequestNotOpen.selector);
        hub.payRequest(1);
        vm.expectRevert(IPaymentHub.RequestNotOpen.selector);
        hub.payRequest(type(uint256).max);
        vm.stopPrank();
    }

    function test_PayRequest_CancelledIdReverts() public {
        uint256 id = _create(payer, AMT, 0);
        vm.prank(payee);
        hub.cancelRequest(id);
        _approve(payer, AMT);
        vm.prank(payer);
        vm.expectRevert(IPaymentHub.RequestNotOpen.selector);
        hub.payRequest(id);
    }

    function test_PayRequest_ExpiredReverts() public {
        uint64 exp = uint64(block.timestamp + 1 hours);
        uint256 id = _create(payer, AMT, exp);
        _approve(payer, AMT);
        vm.warp(exp + 1);
        vm.prank(payer);
        vm.expectRevert(IPaymentHub.RequestExpired.selector);
        hub.payRequest(id);
        assertEq(uint8(_status(id)), uint8(IPaymentHub.Status.Open)); // expiry never mutates status
    }

    function test_PayRequest_PayableExactlyAtExpirySecond() public {
        uint64 exp = uint64(block.timestamp + 1 hours);
        uint256 id = _create(payer, AMT, exp);
        _approve(payer, AMT);
        vm.warp(exp);
        vm.prank(payer);
        hub.payRequest(id);
        assertEq(uint8(_status(id)), uint8(IPaymentHub.Status.Paid));
    }

    function test_PayRequest_NotDesignatedPayerReverts() public {
        uint256 id = _create(payer, AMT, 0);
        _approve(stranger, AMT);
        vm.prank(stranger);
        vm.expectRevert(IPaymentHub.NotDesignatedPayer.selector);
        hub.payRequest(id);
        assertEq(uint8(_status(id)), uint8(IPaymentHub.Status.Open));
    }

    function test_PayRequest_PayeePayingOwnOpenRequestReverts() public {
        uint256 id = _create(address(0), AMT, 0);
        _fundAndApprove(payee, AMT);
        vm.prank(payee);
        vm.expectRevert(IPaymentHub.SelfPayment.selector);
        hub.payRequest(id);
    }

    function test_PayRequest_PayeeOnDesignatedRequestGetsNotDesignatedPayer() public {
        uint256 id = _create(payer, AMT, 0);
        vm.prank(payee);
        vm.expectRevert(IPaymentHub.NotDesignatedPayer.selector);
        hub.payRequest(id);
    }

    function test_PayRequest_InsufficientAllowanceLeavesOpen() public {
        uint256 id = _create(payer, AMT, 0);
        _approve(payer, AMT - 1);
        uint256 payerBefore = usdc.balanceOf(payer);

        vm.prank(payer);
        vm.expectRevert(
            abi.encodeWithSelector(IERC20Errors.ERC20InsufficientAllowance.selector, address(hub), AMT - 1, AMT)
        );
        hub.payRequest(id);

        assertEq(uint8(_status(id)), uint8(IPaymentHub.Status.Open));
        assertEq(usdc.balanceOf(payer), payerBefore);
        assertEq(usdc.balanceOf(payee), 0);
        assertEq(usdc.balanceOf(address(hub)), 0);
    }

    function test_PayRequest_InsufficientBalanceLeavesOpen() public {
        address poor = makeAddr("poor");
        usdc.mint(poor, AMT - 1);
        uint256 id = _create(poor, AMT, 0);
        _approve(poor, AMT);

        vm.prank(poor);
        vm.expectRevert(abi.encodeWithSelector(IERC20Errors.ERC20InsufficientBalance.selector, poor, AMT - 1, AMT));
        hub.payRequest(id);

        assertEq(uint8(_status(id)), uint8(IPaymentHub.Status.Open));
        assertEq(usdc.balanceOf(poor), AMT - 1);
        assertEq(usdc.balanceOf(payee), 0);
        assertEq(usdc.balanceOf(address(hub)), 0);

        // After topping up, the request is still payable.
        usdc.mint(poor, 1);
        vm.prank(poor);
        hub.payRequest(id);
        assertEq(usdc.balanceOf(payee), AMT);
    }

    function test_PayRequest_DoesNotRequireRegistration() public {
        assertFalse(registry.isRegistered(stranger));
        uint256 id = _create(address(0), AMT, 0);
        _approve(stranger, AMT);
        vm.prank(stranger);
        hub.payRequest(id);
        assertEq(usdc.balanceOf(payee), AMT);
    }

    // ----------------------------------------------------------- cancelRequest

    function test_CancelRequest_PayeeSucceedsAndEmits() public {
        uint256 id = _create(payer, AMT, 0);
        vm.expectEmit(true, true, false, true, address(hub));
        emit IPaymentHub.RequestCancelled(id, payee);
        vm.prank(payee);
        hub.cancelRequest(id);
        assertEq(uint8(_status(id)), uint8(IPaymentHub.Status.Cancelled));
        // other fields untouched
        IPaymentHub.Request memory r = hub.getRequest(id);
        assertEq(r.payee, payee);
        assertEq(uint256(r.amount), AMT);
    }

    function test_CancelRequest_RevertsNotPayee() public {
        uint256 id = _create(payer, AMT, 0);
        vm.prank(payer);
        vm.expectRevert(IPaymentHub.NotPayee.selector);
        hub.cancelRequest(id);
        vm.prank(stranger);
        vm.expectRevert(IPaymentHub.NotPayee.selector);
        hub.cancelRequest(id);
        assertEq(uint8(_status(id)), uint8(IPaymentHub.Status.Open));
    }

    function test_CancelRequest_NonexistentIdRevertsNotPayee() public {
        vm.prank(payee);
        vm.expectRevert(IPaymentHub.NotPayee.selector);
        hub.cancelRequest(99);
        vm.prank(stranger);
        vm.expectRevert(IPaymentHub.NotPayee.selector);
        hub.cancelRequest(0);
    }

    function test_CancelRequest_RevertsWhenAlreadyPaid() public {
        uint256 id = _create(payer, AMT, 0);
        _approve(payer, AMT);
        vm.prank(payer);
        hub.payRequest(id);
        vm.prank(payee);
        vm.expectRevert(IPaymentHub.RequestNotOpen.selector);
        hub.cancelRequest(id);
        assertEq(uint8(_status(id)), uint8(IPaymentHub.Status.Paid));
    }

    function test_CancelRequest_RevertsWhenAlreadyCancelled() public {
        uint256 id = _create(payer, AMT, 0);
        vm.startPrank(payee);
        hub.cancelRequest(id);
        vm.expectRevert(IPaymentHub.RequestNotOpen.selector);
        hub.cancelRequest(id);
        vm.stopPrank();
    }

    function test_CancelRequest_ExpiredButOpenCanBeCancelled() public {
        uint64 exp = uint64(block.timestamp + 10);
        uint256 id = _create(payer, AMT, exp);
        vm.warp(exp + 1 days);
        vm.prank(payee);
        hub.cancelRequest(id);
        assertEq(uint8(_status(id)), uint8(IPaymentHub.Status.Cancelled));
    }

    function test_CancelRequest_CannotPayAfterCancel() public {
        uint256 id = _create(address(0), AMT, 0);
        vm.prank(payee);
        hub.cancelRequest(id);
        _approve(payer, AMT);
        vm.prank(payer);
        vm.expectRevert(IPaymentHub.RequestNotOpen.selector);
        hub.payRequest(id);
        assertEq(usdc.balanceOf(payee), 0);
    }

    function test_CancelRequest_PayeeStaysAuthorizedWithoutRegistrationCheck() public {
        // Registration is permanent in UserRegistry; cancel only checks payee identity.
        uint256 id = _create(payer, AMT, 0);
        vm.prank(payee);
        hub.cancelRequest(id);
        assertEq(hub.nextRequestId(), 2);
    }

    // ----------------------------------------------------- unauthorized actions

    function test_Unauthorized_PayCannotPullVictimFunds() public {
        _approve(payer, 500 * ONE_USDC);
        uint256 victimBefore = usdc.balanceOf(payer);

        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(IERC20Errors.ERC20InsufficientAllowance.selector, address(hub), 0, 100));
        hub.pay(recipient, 100, REF);

        assertEq(usdc.balanceOf(payer), victimBefore);
        assertEq(usdc.allowance(payer, address(hub)), 500 * ONE_USDC);
        assertEq(usdc.balanceOf(recipient), 0);
    }

    function test_Unauthorized_AttackerPayOnlySpendsOwnFunds() public {
        _approve(payer, 500 * ONE_USDC); // victim approval stays untouched
        _fundAndApprove(attacker, 100);
        uint256 victimBefore = usdc.balanceOf(payer);

        vm.prank(attacker);
        hub.pay(recipient, 100, REF);

        assertEq(usdc.balanceOf(attacker), 0);
        assertEq(usdc.balanceOf(recipient), 100);
        assertEq(usdc.balanceOf(payer), victimBefore);
        assertEq(usdc.allowance(payer, address(hub)), 500 * ONE_USDC);
    }

    function test_Unauthorized_AttackerCannotPayRequestDesignatedToVictim() public {
        uint256 id = _create(payer, AMT, 0);
        _approve(payer, AMT); // victim approved the hub
        _fundAndApprove(attacker, AMT);
        uint256 victimBefore = usdc.balanceOf(payer);

        vm.prank(attacker);
        vm.expectRevert(IPaymentHub.NotDesignatedPayer.selector);
        hub.payRequest(id);

        assertEq(usdc.balanceOf(payer), victimBefore);
        assertEq(usdc.balanceOf(attacker), AMT);
        assertEq(uint8(_status(id)), uint8(IPaymentHub.Status.Open));
    }

    function test_Unauthorized_AttackerPayRequestOnOpenRequestSpendsOwnFundsOnly() public {
        uint256 id = _create(address(0), AMT, 0);
        _approve(payer, AMT); // victim approval must not be used
        _fundAndApprove(attacker, AMT);
        uint256 victimBefore = usdc.balanceOf(payer);

        vm.prank(attacker);
        hub.payRequest(id);

        assertEq(usdc.balanceOf(attacker), 0);
        assertEq(usdc.balanceOf(payee), AMT);
        assertEq(usdc.balanceOf(payer), victimBefore);
        assertEq(usdc.allowance(payer, address(hub)), AMT);
    }

    function test_Unauthorized_AttackerWithoutAllowanceCannotPayRequest() public {
        uint256 id = _create(address(0), AMT, 0);
        _approve(payer, AMT);
        usdc.mint(attacker, AMT); // balance but no allowance
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(IERC20Errors.ERC20InsufficientAllowance.selector, address(hub), 0, AMT));
        hub.payRequest(id);
        assertEq(uint8(_status(id)), uint8(IPaymentHub.Status.Open));
    }

    function test_Unauthorized_AttackerCannotCancelOthersRequest() public {
        uint256 id = _create(payer, AMT, 0);
        vm.prank(attacker);
        vm.expectRevert(IPaymentHub.NotPayee.selector);
        hub.cancelRequest(id);
    }
}
