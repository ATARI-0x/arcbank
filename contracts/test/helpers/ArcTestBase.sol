// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {MockUSDC} from "./MockUSDC.sol";

/// @notice Shared base for ArcBank unit and fuzz tests.
/// Provides Arc constants and a mock USDC placed at the real Arc USDC address.
///
/// Arc note: on Arc the native gas balance and the USDC ERC-20 balance are one pool. The mock only models
/// the ERC-20 view (6 decimals), which is all ArcBank contracts will use. They never use `msg.value`.
abstract contract ArcTestBase is Test {
    uint256 internal constant ARC_TESTNET_CHAIN_ID = 5042002;
    address internal constant ARC_USDC = 0x3600000000000000000000000000000000000000;
    uint8 internal constant USDC_DECIMALS = 6;
    uint256 internal constant ONE_USDC = 10 ** USDC_DECIMALS;

    MockUSDC internal usdc;

    function setUp() public virtual {
        deployCodeTo("MockUSDC.sol:MockUSDC", "", ARC_USDC);
        usdc = MockUSDC(ARC_USDC);
    }

    /// @dev Creates a labelled address holding `amount` mock USDC (6-decimal raw units).
    function fundedUser(string memory name, uint256 amount) internal returns (address user) {
        user = makeAddr(name);
        usdc.mint(user, amount);
    }
}
