// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";

/// @notice Read-only checks against a fork of live Arc Testnet. Skipped unless RUN_FORK_TESTS=true.
///   bun run contracts:test:fork
/// Uses `ARC_TESTNET_RPC_URL` when set, otherwise the `arc_testnet` endpoint in foundry.toml.
///
/// Arc's USDC ERC-20 is backed by native-coin precompiles that stock Foundry's EVM does not implement, so
/// calls into it revert on a stock `forge` fork. The USDC test below therefore also needs Arc Foundry
/// (`arc-forge`, see https://docs.arc.io/arc/tutorials/install-arc-foundry.md) and ARC_FOUNDRY=true.
contract ArcTestnetForkTest is Test {
    uint256 internal constant ARC_TESTNET_CHAIN_ID = 5042002;
    address internal constant ARC_USDC = 0x3600000000000000000000000000000000000000;

    function setUp() public {
        if (!vm.envOr("RUN_FORK_TESTS", false)) {
            vm.skip(true);
            return;
        }
        string memory url = vm.envOr("ARC_TESTNET_RPC_URL", vm.rpcUrl("arc_testnet"));
        vm.createSelectFork(url);
    }

    function test_forkIsArcTestnet() public view {
        assertEq(block.chainid, ARC_TESTNET_CHAIN_ID);
        assertGt(block.number, 0);
    }

    function test_usdcErc20InterfaceMetadata() public {
        if (!vm.envOr("ARC_FOUNDRY", false)) {
            vm.skip(true);
            return;
        }
        IERC20Metadata token = IERC20Metadata(ARC_USDC);
        assertEq(token.decimals(), 6);
        assertEq(token.symbol(), "USDC");
        assertGt(token.totalSupply(), 0);
    }
}
