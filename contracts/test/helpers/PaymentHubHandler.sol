// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Vm} from "forge-std/Vm.sol";
import {PaymentHub} from "../../PaymentHub.sol";
import {UserRegistry} from "../../UserRegistry.sol";
import {IPaymentHub} from "../../interfaces/IPaymentHub.sol";
import {MockUSDC} from "./MockUSDC.sol";

/// @notice Invariant handler for PaymentHub. Drives bounded random actions from a fixed actor set
/// (actors 0 and 1 registered, 2 and 3 not) and tracks ghost state. Does NOT inherit forge-std Test, so
/// its only public functions are the intended actions and views.
contract PaymentHubHandler {
    Vm internal constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    bytes32 internal constant PAYMENT_SIG = keccak256("Payment(address,address,uint256,bytes32,uint256)");

    PaymentHub public immutable hub;
    MockUSDC public immutable usdc;
    address[4] public actors;

    // ---- ghost state
    uint256 public totalMinted;
    uint256 public createdCount;
    uint256 public directPayOk; // successful pay() calls
    uint256 public payRequestOk;
    uint256 public cancelOk;
    uint256 public directPaymentEvents; // Payment events with requestId 0
    mapping(uint256 => uint256) public paymentEvents; // per request id
    mapping(uint256 => uint8) public seen; // last observed status
    uint256 public maxIdSeen;
    bool public badTransition;
    bool public badDelta;
    bool public badEvent;
    bool public ethAccepted;

    constructor(PaymentHub hub_, UserRegistry registry_, MockUSDC usdc_) {
        hub = hub_;
        usdc = usdc_;
        for (uint256 i = 0; i < 4; i++) {
            address a = address(uint160(0xA11CE0 + i));
            actors[i] = a;
            usdc_.mint(a, 1_000_000_000_000);
            totalMinted += 1_000_000_000_000;
        }
        vm.prank(actors[0]);
        registry_.register("actor_zero", "A0", "");
        vm.prank(actors[1]);
        registry_.register("actor_one", "A1", "");
    }

    function actorsLength() external pure returns (uint256) {
        return 4;
    }

    // -------------------------------------------------------------- actions

    function pay(uint256 fromSeed, uint256 toSeed, uint256 amount, bytes32 ref) external {
        address from = actors[fromSeed % 4];
        address to = actors[toSeed % 4];
        amount = _b(amount, 1, 500_000_000);
        _approve(from, amount);
        uint256 fb = usdc.balanceOf(from);
        uint256 tb = usdc.balanceOf(to);

        vm.recordLogs();
        vm.prank(from);
        try hub.pay(to, amount, ref) {
            directPayOk++;
            if (usdc.balanceOf(from) != fb - amount || usdc.balanceOf(to) != tb + amount) badDelta = true;
            _scan();
        } catch {
            // from == to reverts SelfPayment; nothing may have moved
            if (usdc.balanceOf(from) != fb || usdc.balanceOf(to) != tb) badDelta = true;
        }
        _approve(from, 0);
        _sync();
    }

    function createRequest(uint256 payeeSeed, uint256 payerSeed, uint256 amount, uint256 expiryDelta) external {
        address who = actors[payeeSeed % 4];
        uint256 p = payerSeed % 5;
        address designated = p == 4 ? address(0) : actors[p];
        amount = _b(amount, 1, 500_000_000);
        uint256 d = expiryDelta % 4; // 0: none, 1: 1s, 2: 1h, 3: 3d
        uint64 exp = d == 0 ? 0 : uint64(block.timestamp + (d == 1 ? 1 : d == 2 ? 1 hours : 3 days));

        vm.prank(who);
        try hub.createRequest(designated, amount, exp, keccak256(abi.encode(createdCount))) returns (uint256 id) {
            createdCount++;
            if (id != createdCount) badTransition = true; // ids must be sequential from 1
        } catch {}
        _sync();
    }

    function payRequest(uint256 actorSeed, uint256 idSeed, bool underApprove) external {
        uint256 n = hub.nextRequestId() - 1;
        if (n == 0) return;
        uint256 id = 1 + (idSeed % n);
        IPaymentHub.Request memory r = hub.getRequest(id);
        // Mostly act as a plausible payer (designated one if set); occasionally a random actor.
        address who = (actorSeed % 4 != 0 && r.payer != address(0)) ? r.payer : actors[(actorSeed / 4) % 4];
        underApprove = underApprove && actorSeed % 8 == 0;
        uint256 approveAmt = underApprove ? (r.amount > 0 ? r.amount - 1 : 0) : r.amount;
        _approve(who, approveAmt);
        uint256 fb = usdc.balanceOf(who);
        uint256 tb = usdc.balanceOf(r.payee);

        vm.recordLogs();
        vm.prank(who);
        try hub.payRequest(id) {
            if (usdc.balanceOf(who) != fb - r.amount || usdc.balanceOf(r.payee) != tb + r.amount) badDelta = true;
            if (r.status != IPaymentHub.Status.Open) badTransition = true; // paid a non-open request
            payRequestOk++;
            _scan();
        } catch {
            if (usdc.balanceOf(who) != fb || usdc.balanceOf(r.payee) != tb) badDelta = true;
            if (hub.getRequest(id).status != r.status) badTransition = true; // failed call changed status
        }
        _approve(who, 0);
        _sync();
    }

    function cancelRequest(uint256 actorSeed, uint256 idSeed) external {
        uint256 n = hub.nextRequestId() - 1;
        if (n == 0) return;
        uint256 id = 1 + (idSeed % n);
        vm.prank(actors[actorSeed % 4]);
        try hub.cancelRequest(id) {
            cancelOk++;
        } catch {}
        _sync();
    }

    function warp(uint256 delta) external {
        vm.warp(block.timestamp + (delta % 2 days));
    }

    function sendEth(uint256 amount) external {
        amount = _b(amount, 1, 10 ether);
        vm.deal(address(this), amount);
        (bool ok,) = address(hub).call{value: amount}("");
        if (ok) ethAccepted = true;
    }

    // -------------------------------------------------------------- internals

    function _approve(address who, uint256 amount) internal {
        vm.prank(who);
        usdc.approve(address(hub), amount);
    }

    function _b(uint256 x, uint256 lo, uint256 hi) internal pure returns (uint256) {
        return lo + (x % (hi - lo + 1));
    }

    /// @dev Count Payment events emitted by the hub in the last recorded call and cross-check against storage.
    function _scan() internal {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i = 0; i < logs.length; i++) {
            if (logs[i].emitter != address(hub) || logs[i].topics[0] != PAYMENT_SIG) continue;
            uint256 id = uint256(logs[i].topics[3]);
            address from = address(uint160(uint256(logs[i].topics[1])));
            address to = address(uint160(uint256(logs[i].topics[2])));
            (uint256 amount, bytes32 ref) = abi.decode(logs[i].data, (uint256, bytes32));
            if (id == 0) {
                directPaymentEvents++;
                if (from == to || amount == 0) badEvent = true;
            } else {
                paymentEvents[id]++;
                IPaymentHub.Request memory r = hub.getRequest(id);
                if (r.payee != to || r.amount != amount || r.referenceHash != ref || from == to) badEvent = true;
                if (r.payer != address(0) && r.payer != from) badEvent = true;
            }
        }
    }

    /// @dev Check every request only moved None->Open->Paid or Open->Cancelled.
    function _sync() internal {
        uint256 n = hub.nextRequestId() - 1;
        maxIdSeen = n;
        for (uint256 id = 1; id <= n; id++) {
            uint8 prev = seen[id];
            uint8 cur = uint8(hub.getRequest(id).status);
            if (cur != prev) {
                bool ok = (prev == 0 && cur == 1) || (prev == 1 && (cur == 2 || cur == 3));
                if (!ok) badTransition = true;
                seen[id] = cur;
            }
        }
    }
}
