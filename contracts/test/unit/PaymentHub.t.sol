// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20Errors} from "@openzeppelin/contracts/interfaces/draft-IERC6093.sol";
import {PaymentHubBase} from "../helpers/PaymentHubBase.sol";
import {Token18} from "../helpers/PaymentHubTokens.sol";
import {PaymentHub} from "../../PaymentHub.sol";
import {IPaymentHub} from "../../interfaces/IPaymentHub.sol";
import {IUserRegistry} from "../../interfaces/IUserRegistry.sol";

/// @notice Unit tests: constructor, pay, createRequest.
contract PaymentHubTest is PaymentHubBase {
    // ------------------------------------------------------------ constructor

    function test_Constructor_SetsImmutablesAndNextId() public view {
        assertEq(address(hub.usdc()), ARC_USDC);
        assertEq(address(hub.registry()), address(registry));
        assertEq(hub.nextRequestId(), 1);
    }

    function test_Constructor_RevertsZeroAddress() public {
        vm.expectRevert(IPaymentHub.ZeroAddress.selector);
        new PaymentHub(address(0), address(registry));
        vm.expectRevert(IPaymentHub.ZeroAddress.selector);
        new PaymentHub(ARC_USDC, address(0));
        vm.expectRevert(IPaymentHub.ZeroAddress.selector);
        new PaymentHub(address(0), address(0));
    }

    function test_Constructor_RevertsNotAContract() public {
        address eoa = makeAddr("eoa");
        vm.expectRevert(IPaymentHub.NotAContract.selector);
        new PaymentHub(eoa, address(registry));
        vm.expectRevert(IPaymentHub.NotAContract.selector);
        new PaymentHub(ARC_USDC, eoa);
        vm.expectRevert(IPaymentHub.NotAContract.selector);
        new PaymentHub(eoa, eoa);
    }

    function test_Constructor_RevertsInvalidUsdcDecimals() public {
        Token18 t = new Token18();
        vm.expectRevert(IPaymentHub.InvalidUsdcDecimals.selector);
        new PaymentHub(address(t), address(registry));
    }

    function test_Constructor_RevertsWhenUsdcHasNoDecimals() public {
        // registry has no decimals(): the call error propagates.
        vm.expectRevert();
        new PaymentHub(address(registry), address(registry));
    }

    // -------------------------------------------------------------------- pay

    function test_Pay_MovesExactAmountAndEmitsPayment() public {
        uint256 amt = 123_456;
        _approve(payer, amt);
        uint256 payerBefore = usdc.balanceOf(payer);

        vm.expectEmit(true, true, true, true, address(hub));
        emit IPaymentHub.Payment(payer, recipient, amt, REF, 0);
        vm.prank(payer);
        hub.pay(recipient, amt, REF);

        assertEq(usdc.balanceOf(payer), payerBefore - amt);
        assertEq(usdc.balanceOf(recipient), amt);
        assertEq(usdc.balanceOf(address(hub)), 0);
    }

    function test_Pay_WorksForUnregisteredPayerAndPayee() public {
        assertFalse(registry.isRegistered(payer));
        assertFalse(registry.isRegistered(recipient));
        _approve(payer, 5 * ONE_USDC);
        vm.prank(payer);
        hub.pay(recipient, 5 * ONE_USDC, bytes32(0));
        assertEq(usdc.balanceOf(recipient), 5 * ONE_USDC);
    }

    function test_Pay_RevertsZeroAmount() public {
        vm.prank(payer);
        vm.expectRevert(IPaymentHub.ZeroAmount.selector);
        hub.pay(recipient, 0, REF);
    }

    function test_Pay_RevertsInvalidRecipient() public {
        _approve(payer, 10);
        vm.startPrank(payer);
        vm.expectRevert(IPaymentHub.InvalidRecipient.selector);
        hub.pay(address(0), 1, REF);
        vm.expectRevert(IPaymentHub.InvalidRecipient.selector);
        hub.pay(address(hub), 1, REF);
        vm.expectRevert(IPaymentHub.InvalidRecipient.selector);
        hub.pay(ARC_USDC, 1, REF);
        vm.stopPrank();
    }

    function test_Pay_RevertsSelfPayment() public {
        _approve(payer, 10);
        vm.prank(payer);
        vm.expectRevert(IPaymentHub.SelfPayment.selector);
        hub.pay(payer, 1, REF);
    }

    function test_Pay_RevertsInsufficientAllowance() public {
        _approve(payer, 99);
        vm.prank(payer);
        vm.expectRevert(abi.encodeWithSelector(IERC20Errors.ERC20InsufficientAllowance.selector, address(hub), 99, 100));
        hub.pay(recipient, 100, REF);
        assertEq(usdc.balanceOf(recipient), 0);
    }

    function test_Pay_RevertsInsufficientBalance() public {
        address poor = makeAddr("poor");
        usdc.mint(poor, 50);
        _approve(poor, 100);
        vm.prank(poor);
        vm.expectRevert(abi.encodeWithSelector(IERC20Errors.ERC20InsufficientBalance.selector, poor, 50, 100));
        hub.pay(recipient, 100, REF);
        assertEq(usdc.balanceOf(poor), 50);
        assertEq(usdc.balanceOf(recipient), 0);
    }

    function test_Pay_ConsumesAllowanceExactly() public {
        _approve(payer, 150);
        vm.prank(payer);
        hub.pay(recipient, 100, REF);
        assertEq(usdc.allowance(payer, address(hub)), 50);

        vm.prank(payer);
        hub.pay(recipient, 50, REF);
        assertEq(usdc.allowance(payer, address(hub)), 0);
        assertEq(usdc.balanceOf(address(hub)), 0);
    }

    function test_Pay_DoesNotTouchRequestCounter() public {
        _approve(payer, 10);
        vm.prank(payer);
        hub.pay(recipient, 10, REF);
        assertEq(hub.nextRequestId(), 1);
    }

    // ----------------------------------------------------------- createRequest

    function test_CreateRequest_StoresFieldsAndEmits() public {
        uint64 exp = uint64(block.timestamp + 1 days);
        vm.expectEmit(true, true, true, true, address(hub));
        emit IPaymentHub.RequestCreated(1, payee, payer, 42 * ONE_USDC, exp, REF);
        vm.prank(payee);
        uint256 id = hub.createRequest(payer, 42 * ONE_USDC, exp, REF);

        assertEq(id, 1);
        assertEq(hub.nextRequestId(), 2);
        IPaymentHub.Request memory r = hub.getRequest(id);
        assertEq(r.payee, payee);
        assertEq(r.payer, payer);
        assertEq(uint256(r.amount), 42 * ONE_USDC);
        assertEq(uint256(r.expiresAt), uint256(exp));
        assertEq(uint256(r.createdAt), block.timestamp);
        assertEq(uint8(r.status), uint8(IPaymentHub.Status.Open));
        assertEq(r.referenceHash, REF);
        // No funds move on creation.
        assertEq(usdc.balanceOf(address(hub)), 0);
    }

    function test_CreateRequest_SequentialIds() public {
        assertEq(_create(payer, 1, 0), 1);
        assertEq(_create(payer, 1, 0), 2);
        assertEq(_create(address(0), 1, 0), 3);
        assertEq(hub.nextRequestId(), 4);
    }

    function test_CreateRequest_RevertsNotRegistered() public {
        vm.prank(payer);
        vm.expectRevert(IPaymentHub.NotRegistered.selector);
        hub.createRequest(stranger, 1, 0, REF);
    }

    function test_CreateRequest_RevertsZeroAmount() public {
        vm.prank(payee);
        vm.expectRevert(IPaymentHub.ZeroAmount.selector);
        hub.createRequest(payer, 0, 0, REF);
    }

    function test_CreateRequest_AmountTooLargeAndMaxOk() public {
        uint256 max = type(uint128).max;
        vm.prank(payee);
        vm.expectRevert(IPaymentHub.AmountTooLarge.selector);
        hub.createRequest(payer, max + 1, 0, REF);

        uint256 id = _create(payer, max, 0);
        assertEq(uint256(hub.getRequest(id).amount), max);
    }

    function test_CreateRequest_RevertsSelfPayment() public {
        vm.prank(payee);
        vm.expectRevert(IPaymentHub.SelfPayment.selector);
        hub.createRequest(payee, 1, 0, REF);
    }

    function test_CreateRequest_RevertsInvalidRecipientPayer() public {
        vm.startPrank(payee);
        vm.expectRevert(IPaymentHub.InvalidRecipient.selector);
        hub.createRequest(address(hub), 1, 0, REF);
        vm.expectRevert(IPaymentHub.InvalidRecipient.selector);
        hub.createRequest(ARC_USDC, 1, 0, REF);
        vm.stopPrank();
    }

    function test_CreateRequest_RevertsInvalidExpiry() public {
        vm.startPrank(payee);
        vm.expectRevert(IPaymentHub.InvalidExpiry.selector);
        hub.createRequest(payer, 1, uint64(block.timestamp), REF);
        vm.expectRevert(IPaymentHub.InvalidExpiry.selector);
        hub.createRequest(payer, 1, uint64(block.timestamp - 1), REF);
        vm.expectRevert(IPaymentHub.InvalidExpiry.selector);
        hub.createRequest(payer, 1, 1, REF);
        vm.stopPrank();
        // one second in the future is fine
        uint256 id = _create(payer, 1, uint64(block.timestamp + 1));
        assertEq(id, 1);
    }

    function test_CreateRequest_OpenToAnyoneWhenPayerZero() public {
        uint256 id = _create(address(0), 7, 0);
        assertEq(hub.getRequest(id).payer, address(0));
    }

    function test_CreateRequest_ZeroExpiryMeansNoExpiry() public {
        uint256 id = _create(payer, 7, 0);
        assertEq(uint256(hub.getRequest(id).expiresAt), 0);
        vm.warp(block.timestamp + 3650 days);
        _approve(payer, 7);
        vm.prank(payer);
        hub.payRequest(id);
        assertEq(uint8(_status(id)), uint8(IPaymentHub.Status.Paid));
    }

    function test_CreateRequest_MovesNoFunds() public {
        _approve(payer, 100);
        uint256 before_ = usdc.balanceOf(payer);
        _create(payer, 100, 0);
        assertEq(usdc.balanceOf(payer), before_);
        assertEq(usdc.balanceOf(payee), 0);
    }
}
