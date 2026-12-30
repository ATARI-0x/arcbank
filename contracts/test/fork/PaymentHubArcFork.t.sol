// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PaymentHub} from "../../PaymentHub.sol";
import {UserRegistry} from "../../UserRegistry.sol";
import {IPaymentHub} from "../../interfaces/IPaymentHub.sol";

/// @title PaymentHub against real Arc USDC (fork) — documents a tooling limitation
/// @notice Arc's USDC at 0x3600...0000 is an ERC-20 facade over native-coin precompiles. Stock `forge`
/// (anvil/revm without Arc's precompiles) CANNOT execute those precompiles: any call that moves USDC
/// (`transfer`, `transferFrom`, and therefore `PaymentHub.pay` / `payRequest`) reverts on a stock fork.
/// For that reason EVERY other PaymentHub test (unit, fuzz, invariant) runs against `MockUSDC` etched at
/// the real Arc USDC address and exercises only the six-decimal ERC-20 interface the hub uses.
///
/// The tests below are the real-USDC counterpart. They are skipped unless BOTH:
///   RUN_FORK_TESTS=true   (opt in to network access, same switch as ArcTestnetFork.t.sol)
///   ARC_FOUNDRY=true      (running under Arc Foundry `arc-forge`, which implements the precompiles;
///                          see https://docs.arc.io/arc/tutorials/install-arc-foundry.md)
/// Uses `ARC_TESTNET_RPC_URL` when set, otherwise the `arc_testnet` endpoint in foundry.toml.
///
/// On Arc the native gas balance and the USDC ERC-20 balance are one pool, so these tests fund wallets with
/// `vm.deal` and always read balances through the six-decimal ERC-20 `balanceOf` view.
contract PaymentHubArcForkTest is Test {
    address internal constant ARC_USDC = 0x3600000000000000000000000000000000000000;

    PaymentHub internal hub;
    UserRegistry internal registry;
    address internal payee = makeAddr("payee");
    address internal payer = makeAddr("payer");

    function setUp() public {
        if (!vm.envOr("RUN_FORK_TESTS", false) || !vm.envOr("ARC_FOUNDRY", false)) {
            vm.skip(true);
            return;
        }
        vm.createSelectFork(vm.envOr("ARC_TESTNET_RPC_URL", vm.rpcUrl("arc_testnet")));
        registry = new UserRegistry();
        hub = new PaymentHub(ARC_USDC, address(registry)); // also checks decimals() == 6 on real USDC
        vm.prank(payee);
        registry.register("fork_payee", "Payee", "");
    }

    function test_fork_constructorAcceptsRealArcUsdc() public view {
        assertEq(address(hub.usdc()), ARC_USDC);
        assertEq(hub.nextRequestId(), 1);
    }

    function test_fork_payMovesRealUsdc() public {
        uint256 amount = 1e6; // 1 USDC
        vm.deal(payer, 10e18); // fund native/USDC pool; gas also paid in USDC on Arc
        uint256 payerBefore = IERC20(ARC_USDC).balanceOf(payer);
        vm.prank(payer);
        IERC20(ARC_USDC).approve(address(hub), amount);

        vm.prank(payer);
        hub.pay(payee, amount, bytes32("fork"));

        assertEq(IERC20(ARC_USDC).balanceOf(payer), payerBefore - amount);
        assertEq(IERC20(ARC_USDC).balanceOf(payee), amount);
        assertEq(IERC20(ARC_USDC).balanceOf(address(hub)), 0);
    }

    function test_fork_payRequestSettlesWithRealUsdc() public {
        uint256 amount = 2e6;
        vm.deal(payer, 10e18);
        vm.prank(payee);
        uint256 id = hub.createRequest(payer, amount, 0, bytes32("fork"));
        vm.prank(payer);
        IERC20(ARC_USDC).approve(address(hub), amount);

        vm.prank(payer);
        hub.payRequest(id);

        assertEq(uint8(hub.getRequest(id).status), uint8(IPaymentHub.Status.Paid));
        assertEq(IERC20(ARC_USDC).balanceOf(payee), amount);
        assertEq(IERC20(ARC_USDC).balanceOf(address(hub)), 0);
    }
}
