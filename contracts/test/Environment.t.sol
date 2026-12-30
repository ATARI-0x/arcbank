// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ArcTestBase} from "./helpers/ArcTestBase.sol";

/// @notice Smoke tests for the contract development environment itself. No ArcBank contracts exist yet.
contract EnvironmentTest is ArcTestBase {
    function test_arcConstants() public pure {
        assertEq(ARC_TESTNET_CHAIN_ID, 5042002);
        assertEq(ARC_USDC, 0x3600000000000000000000000000000000000000);
        assertEq(ONE_USDC, 1_000_000);
    }

    function test_mockUsdcLivesAtArcUsdcAddress() public view {
        assertEq(address(usdc), ARC_USDC);
        assertEq(usdc.decimals(), 6);
        assertEq(usdc.symbol(), "USDC");
    }

    function test_fundedUserHoldsRawUnits() public {
        address alice = fundedUser("alice", 25 * ONE_USDC);
        assertEq(usdc.balanceOf(alice), 25_000_000);
    }

    function testFuzz_transferMovesExactAmount(uint96 amount) public {
        address alice = fundedUser("alice", amount);
        address bob = makeAddr("bob");
        vm.prank(alice);
        assertTrue(usdc.transfer(bob, amount));
        assertEq(usdc.balanceOf(bob), amount);
        assertEq(usdc.balanceOf(alice), 0);
    }
}
