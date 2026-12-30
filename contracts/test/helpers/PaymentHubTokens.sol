// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @notice TEST-ONLY tokens used to exercise PaymentHub failure paths. Never deployed.

/// @dev Default OZ ERC20 (18 decimals) to hit InvalidUsdcDecimals.
contract Token18 is ERC20 {
    constructor() ERC20("T18", "T18") {}

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

/// @dev 6-decimal token whose transferFrom returns false without reverting or moving funds.
contract ReturnFalseToken is ERC20 {
    constructor() ERC20("False", "FALSE") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function transferFrom(address, address, uint256) public pure override returns (bool) {
        return false;
    }
}

/// @dev 6-decimal token that reverts when the sender or recipient is blocked (like Arc USDC blocklist).
contract BlocklistToken is ERC20 {
    error Blocked(address account);

    mapping(address => bool) public blocked;

    constructor() ERC20("Block", "BLK") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function setBlocked(address account, bool value) external {
        blocked[account] = value;
    }

    function _update(address from, address to, uint256 value) internal override {
        if (blocked[from]) revert Blocked(from);
        if (blocked[to]) revert Blocked(to);
        super._update(from, to, value);
    }
}

/// @dev 6-decimal token that, when armed, makes one low-level call from inside transferFrom
/// (before moving funds), recording whether it succeeded and what it returned. It can also act as an
/// arbitrary caller via `exec` (e.g. to register itself and create requests as a contract payee).
contract ReentrantToken is ERC20 {
    address public target;
    bytes public data;
    bool public armed;
    bool public reentered;
    bool public reentrySuccess;
    bytes public reentryReturn;

    constructor() ERC20("Reenter", "RE") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    function arm(address target_, bytes calldata data_) external {
        target = target_;
        data = data_;
        armed = true;
        reentered = false;
    }

    function exec(address target_, bytes calldata data_) external returns (bytes memory ret) {
        bool ok;
        (ok, ret) = target_.call(data_);
        require(ok, "exec failed");
    }

    function transferFrom(address from, address to, uint256 amount) public override returns (bool) {
        if (armed) {
            armed = false;
            reentered = true;
            (reentrySuccess, reentryReturn) = target.call(data);
        }
        return super.transferFrom(from, to, amount);
    }
}
