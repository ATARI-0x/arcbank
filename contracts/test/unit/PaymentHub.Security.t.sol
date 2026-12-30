// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {PaymentHubBase} from "../helpers/PaymentHubBase.sol";
import {ReturnFalseToken, BlocklistToken, ReentrantToken} from "../helpers/PaymentHubTokens.sol";
import {PaymentHub} from "../../PaymentHub.sol";
import {IPaymentHub} from "../../interfaces/IPaymentHub.sol";

/// @notice Failed-transfer, reentrancy and no-msg.value tests. Tokens are test-only helpers used as the hub's USDC.
contract PaymentHubSecurityTest is PaymentHubBase {
    uint256 internal constant AMT = 10 * 1e6;

    // ---------------------------------------------- (a) transferFrom returns false

    function test_FalseReturnToken_PayRequestRevertsAndStaysOpen() public {
        ReturnFalseToken t = new ReturnFalseToken();
        PaymentHub h = new PaymentHub(address(t), address(registry));
        t.mint(payer, AMT);
        vm.prank(payer);
        t.approve(address(h), AMT);
        vm.prank(payee);
        uint256 id = h.createRequest(payer, AMT, 0, REF);

        vm.prank(payer);
        vm.expectRevert(abi.encodeWithSelector(SafeERC20.SafeERC20FailedOperation.selector, address(t)));
        h.payRequest(id);

        assertEq(uint8(h.getRequest(id).status), uint8(IPaymentHub.Status.Open));
        assertEq(t.balanceOf(payer), AMT);
        assertEq(t.balanceOf(payee), 0);
        assertEq(t.balanceOf(address(h)), 0);
    }

    function test_FalseReturnToken_PayReverts() public {
        ReturnFalseToken t = new ReturnFalseToken();
        PaymentHub h = new PaymentHub(address(t), address(registry));
        t.mint(payer, AMT);
        vm.prank(payer);
        t.approve(address(h), AMT);
        vm.prank(payer);
        vm.expectRevert(abi.encodeWithSelector(SafeERC20.SafeERC20FailedOperation.selector, address(t)));
        h.pay(recipient, AMT, REF);
        assertEq(t.balanceOf(recipient), 0);
    }

    // ------------------------------------------------------- (b) blocklist token

    function _blocklistHub() internal returns (BlocklistToken t, PaymentHub h, uint256 id) {
        t = new BlocklistToken();
        h = new PaymentHub(address(t), address(registry));
        t.mint(payer, AMT);
        vm.prank(payer);
        t.approve(address(h), AMT);
        vm.prank(payee);
        id = h.createRequest(payer, AMT, 0, REF);
    }

    function test_Blocklist_BlockedSenderRevertsAndRequestStaysOpen() public {
        (BlocklistToken t, PaymentHub h, uint256 id) = _blocklistHub();
        t.setBlocked(payer, true);
        vm.prank(payer);
        vm.expectRevert(abi.encodeWithSelector(BlocklistToken.Blocked.selector, payer));
        h.payRequest(id);
        assertEq(uint8(h.getRequest(id).status), uint8(IPaymentHub.Status.Open));
        assertEq(t.balanceOf(payer), AMT);

        // Unblocking makes the same request payable.
        t.setBlocked(payer, false);
        vm.prank(payer);
        h.payRequest(id);
        assertEq(t.balanceOf(payee), AMT);
    }

    function test_Blocklist_BlockedRecipientRevertsAndRequestStaysOpen() public {
        (BlocklistToken t, PaymentHub h, uint256 id) = _blocklistHub();
        t.setBlocked(payee, true);
        vm.prank(payer);
        vm.expectRevert(abi.encodeWithSelector(BlocklistToken.Blocked.selector, payee));
        h.payRequest(id);
        assertEq(uint8(h.getRequest(id).status), uint8(IPaymentHub.Status.Open));
        assertEq(t.balanceOf(payer), AMT);
        assertEq(t.balanceOf(payee), 0);
        assertEq(t.balanceOf(address(h)), 0);
    }

    function test_Blocklist_PayRevertsForBlockedParties() public {
        (BlocklistToken t, PaymentHub h,) = _blocklistHub();
        t.setBlocked(recipient, true);
        vm.prank(payer);
        vm.expectRevert(abi.encodeWithSelector(BlocklistToken.Blocked.selector, recipient));
        h.pay(recipient, AMT, REF);
        t.setBlocked(recipient, false);
        t.setBlocked(payer, true);
        vm.prank(payer);
        vm.expectRevert(abi.encodeWithSelector(BlocklistToken.Blocked.selector, payer));
        h.pay(recipient, AMT, REF);
        assertEq(t.balanceOf(payer), AMT);
    }

    function test_Blocklist_BlockedPayeeCanStillCancel() public {
        (BlocklistToken t, PaymentHub h, uint256 id) = _blocklistHub();
        t.setBlocked(payee, true);
        vm.prank(payee);
        h.cancelRequest(id);
        assertEq(uint8(h.getRequest(id).status), uint8(IPaymentHub.Status.Cancelled));
    }

    // ------------------------------------------------------ (c) reentrant token

    function _reentrantHub() internal returns (ReentrantToken t, PaymentHub h) {
        t = new ReentrantToken();
        h = new PaymentHub(address(t), address(registry));
        t.mint(payer, 10 * AMT);
        vm.prank(payer);
        t.approve(address(h), 10 * AMT);
    }

    function test_Reentrancy_PayReentryBlocked() public {
        (ReentrantToken t, PaymentHub h) = _reentrantHub();
        t.mint(address(t), AMT);
        // During pay(), the token tries to call pay() again.
        t.arm(address(h), abi.encodeCall(PaymentHub.pay, (stranger, 1, REF)));

        vm.prank(payer);
        h.pay(recipient, AMT, REF);

        assertTrue(t.reentered());
        assertFalse(t.reentrySuccess());
        assertEq(bytes4(t.reentryReturn()), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        assertEq(t.balanceOf(recipient), AMT);
        assertEq(t.balanceOf(stranger), 0);
        assertEq(t.balanceOf(address(h)), 0);
        assertEq(t.balanceOf(payer), 9 * AMT);
    }

    function test_Reentrancy_PayRequestReentryFromPayBlocked() public {
        (ReentrantToken t, PaymentHub h) = _reentrantHub();
        vm.prank(payee);
        uint256 id = h.createRequest(address(0), AMT, 0, REF);
        t.arm(address(h), abi.encodeCall(PaymentHub.payRequest, (id)));

        vm.prank(payer);
        h.pay(recipient, AMT, REF);

        assertFalse(t.reentrySuccess());
        assertEq(bytes4(t.reentryReturn()), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        assertEq(uint8(h.getRequest(id).status), uint8(IPaymentHub.Status.Open));
        assertEq(t.balanceOf(payee), 0);
    }

    function test_Reentrancy_PayReentryFromPayRequestBlocked() public {
        (ReentrantToken t, PaymentHub h) = _reentrantHub();
        vm.prank(payee);
        uint256 id = h.createRequest(payer, AMT, 0, REF);
        t.arm(address(h), abi.encodeCall(PaymentHub.pay, (stranger, 1, REF)));

        vm.prank(payer);
        h.payRequest(id);

        assertFalse(t.reentrySuccess());
        assertEq(bytes4(t.reentryReturn()), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        assertEq(uint8(h.getRequest(id).status), uint8(IPaymentHub.Status.Paid));
        assertEq(t.balanceOf(payee), AMT);
        assertEq(t.balanceOf(stranger), 0);
        assertEq(t.balanceOf(payer), 9 * AMT);
        assertEq(t.balanceOf(address(h)), 0);
    }

    function test_Reentrancy_DoublePayRequestReentryBlocked() public {
        (ReentrantToken t, PaymentHub h) = _reentrantHub();
        vm.prank(payee);
        uint256 id = h.createRequest(address(0), AMT, 0, REF);
        // Token re-enters payRequest for the SAME id; guard (and Paid status) must stop a double payment.
        t.arm(address(h), abi.encodeCall(PaymentHub.payRequest, (id)));

        vm.prank(payer);
        h.payRequest(id);

        assertFalse(t.reentrySuccess());
        assertEq(bytes4(t.reentryReturn()), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        assertEq(t.balanceOf(payee), AMT);
        assertEq(t.balanceOf(payer), 9 * AMT);
        assertEq(uint8(h.getRequest(id).status), uint8(IPaymentHub.Status.Paid));
    }

    /// cancelRequest has no nonReentrant guard; status is set to Paid BEFORE the transfer, so a payee
    /// contract cancelling from inside the transfer hook fails with RequestNotOpen.
    function test_Reentrancy_CancelDuringPayRequestSeesPaidStatus() public {
        (ReentrantToken t, PaymentHub h) = _reentrantHub();
        // The token itself registers and becomes the payee, so msg.sender == payee during the hook.
        t.exec(address(registry), abi.encodeCall(registry.register, (bytes32("token_payee"), "T", "")));
        bytes memory ret = t.exec(address(h), abi.encodeCall(PaymentHub.createRequest, (payer, AMT, 0, REF)));
        uint256 id = abi.decode(ret, (uint256));
        t.arm(address(h), abi.encodeCall(PaymentHub.cancelRequest, (id)));

        vm.prank(payer);
        h.payRequest(id);

        assertFalse(t.reentrySuccess());
        assertEq(bytes4(t.reentryReturn()), IPaymentHub.RequestNotOpen.selector);
        assertEq(uint8(h.getRequest(id).status), uint8(IPaymentHub.Status.Paid));
        assertEq(t.balanceOf(address(t)), AMT);
        assertEq(t.balanceOf(payer), 9 * AMT);
        assertEq(t.balanceOf(address(h)), 0);
    }

    /// Cancelling a DIFFERENT open request from inside the hook is legitimate; state stays consistent.
    function test_Reentrancy_CancelOtherRequestDuringPayRequestIsConsistent() public {
        (ReentrantToken t, PaymentHub h) = _reentrantHub();
        t.exec(address(registry), abi.encodeCall(registry.register, (bytes32("token_payee"), "T", "")));
        uint256 id1 = abi.decode(
            t.exec(address(h), abi.encodeCall(PaymentHub.createRequest, (payer, AMT, 0, REF))), (uint256)
        );
        uint256 id2 = abi.decode(
            t.exec(address(h), abi.encodeCall(PaymentHub.createRequest, (payer, AMT, 0, REF))), (uint256)
        );
        t.arm(address(h), abi.encodeCall(PaymentHub.cancelRequest, (id2)));

        vm.prank(payer);
        h.payRequest(id1);

        assertTrue(t.reentrySuccess());
        assertEq(uint8(h.getRequest(id1).status), uint8(IPaymentHub.Status.Paid));
        assertEq(uint8(h.getRequest(id2).status), uint8(IPaymentHub.Status.Cancelled));
        assertEq(t.balanceOf(address(t)), AMT); // paid exactly once
        assertEq(t.balanceOf(address(h)), 0);
    }

    // ------------------------------------------------------------- no msg.value

    function test_NoValue_PlainEthSendReverts() public {
        vm.deal(address(this), 1 ether);
        (bool ok,) = address(hub).call{value: 1 ether}("");
        assertFalse(ok);
        assertEq(address(hub).balance, 0);
    }

    function test_NoValue_UnknownSelectorReverts() public {
        vm.deal(address(this), 1 ether);
        (bool ok,) = address(hub).call{value: 1}(abi.encodeWithSelector(bytes4(0xdeadbeef), uint256(1)));
        assertFalse(ok);
        (ok,) = address(hub).call(abi.encodeWithSelector(bytes4(0xdeadbeef)));
        assertFalse(ok);
        assertEq(address(hub).balance, 0);
    }

    function test_NoValue_EveryFunctionRejectsValue() public {
        uint256 id = _create(payer, AMT, 0);
        _approve(payer, 100 * AMT);
        vm.deal(payer, 10 ether);
        vm.deal(payee, 10 ether);
        bool ok;

        vm.prank(payer);
        (ok,) = address(hub).call{value: 1}(abi.encodeCall(hub.pay, (recipient, AMT, REF)));
        assertFalse(ok, "pay");

        vm.prank(payee);
        (ok,) = address(hub).call{value: 1}(abi.encodeCall(hub.createRequest, (payer, AMT, 0, REF)));
        assertFalse(ok, "createRequest");

        vm.prank(payer);
        (ok,) = address(hub).call{value: 1}(abi.encodeCall(hub.payRequest, (id)));
        assertFalse(ok, "payRequest");

        vm.prank(payee);
        (ok,) = address(hub).call{value: 1}(abi.encodeCall(hub.cancelRequest, (id)));
        assertFalse(ok, "cancelRequest");

        (ok,) = address(hub).call{value: 1}(abi.encodeCall(hub.getRequest, (id)));
        assertFalse(ok, "getRequest");
        (ok,) = address(hub).call{value: 1}(abi.encodeCall(hub.nextRequestId, ()));
        assertFalse(ok, "nextRequestId");
        (ok,) = address(hub).call{value: 1}(abi.encodeCall(hub.usdc, ()));
        assertFalse(ok, "usdc");
        (ok,) = address(hub).call{value: 1}(abi.encodeCall(hub.registry, ()));
        assertFalse(ok, "registry");

        // Nothing changed.
        assertEq(uint8(_status(id)), uint8(IPaymentHub.Status.Open));
        assertEq(usdc.balanceOf(recipient), 0);
        assertEq(address(hub).balance, 0);
        assertEq(payer.balance, 10 ether);
    }

    function test_NoValue_ZeroValueCallsStillWork() public {
        _approve(payer, AMT);
        vm.prank(payer);
        (bool ok,) = address(hub).call{value: 0}(abi.encodeCall(hub.pay, (recipient, AMT, REF)));
        assertTrue(ok);
        assertEq(address(hub).balance, 0);
    }
}
