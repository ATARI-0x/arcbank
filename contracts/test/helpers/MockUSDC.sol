// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice TEST-ONLY stand-in for Arc's ERC-20 USDC interface (6 decimals).
/// Never deployed. Unit tests place it at the real USDC address with `deployCodeTo`, so contracts
/// under test can use the same constant they will use on Arc.
contract MockUSDC is ERC20 {
    constructor() ERC20("USDC", "USDC") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}
