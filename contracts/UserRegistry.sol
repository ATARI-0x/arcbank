// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IUserRegistry} from "./interfaces/IUserRegistry.sol";

/// @title UserRegistry
/// @notice Permanent, self-managed wallet profiles with unique canonical handles.
/// @dev Intended for Arc Testnet (chain ID 5042002). No chain-specific operations,
/// privileges, external calls, deletion, or upgrade mechanisms are present.
contract UserRegistry is IUserRegistry {
    /// @inheritdoc IUserRegistry
    uint64 public constant override HANDLE_CHANGE_COOLDOWN = 30 days;

    /// @inheritdoc IUserRegistry
    uint256 public constant override MAX_DISPLAY_NAME_BYTES = 32;

    /// @inheritdoc IUserRegistry
    uint256 public constant override MAX_METADATA_URI_BYTES = 128;

    /// @inheritdoc IUserRegistry
    uint256 public constant override MIN_HANDLE_LENGTH = 3;

    /// @inheritdoc IUserRegistry
    uint256 public constant override MAX_HANDLE_LENGTH = 20;

    /// @notice Permanent profile data indexed by wallet.
    /// @dev Only the corresponding wallet may write its profile.
    mapping(address => Profile) private profiles;

    /// @inheritdoc IUserRegistry
    mapping(bytes32 => address) public override handleOwner;

    /// @inheritdoc IUserRegistry
    uint256 public override totalUsers;

    /// @inheritdoc IUserRegistry
    function register(bytes32 handle, string calldata displayName, string calldata metadataURI)
        external
        override
    {
        Profile storage profile = profiles[msg.sender];
        if (profile.registeredAt != 0) revert AlreadyRegistered();
        if (!_isValidHandle(handle)) revert InvalidHandle();
        if (handleOwner[handle] != address(0)) revert HandleTaken();
        _validateFields(displayName, metadataURI);

        // Arc timestamps fit uint64; registration time is never subsequently modified.
        uint64 timestamp = uint64(block.timestamp);
        profile.registeredAt = timestamp;
        profile.handle = handle;
        profile.displayName = displayName;
        profile.metadataURI = metadataURI;
        handleOwner[handle] = msg.sender;
        totalUsers += 1;

        emit Registered(msg.sender, handle, timestamp);
    }

    /// @inheritdoc IUserRegistry
    function updateProfile(string calldata displayName, string calldata metadataURI)
        external
        override
    {
        Profile storage profile = profiles[msg.sender];
        if (profile.registeredAt == 0) revert NotRegistered();
        _validateFields(displayName, metadataURI);

        profile.displayName = displayName;
        profile.metadataURI = metadataURI;

        emit ProfileUpdated(msg.sender);
    }

    /// @inheritdoc IUserRegistry
    function changeHandle(bytes32 newHandle) external override {
        Profile storage profile = profiles[msg.sender];
        if (profile.registeredAt == 0) revert NotRegistered();
        if (!_isValidHandle(newHandle)) revert InvalidHandle();

        bytes32 oldHandle = profile.handle;
        if (newHandle == oldHandle) revert HandleUnchanged();
        if (handleOwner[newHandle] != address(0)) revert HandleTaken();

        uint64 lastChangedAt = profile.handleChangedAt;
        if (lastChangedAt != 0) {
            uint64 availableAt = lastChangedAt + HANDLE_CHANGE_COOLDOWN;
            if (block.timestamp < availableAt) revert HandleChangeCooldown(availableAt);
        }

        delete handleOwner[oldHandle];
        handleOwner[newHandle] = msg.sender;
        profile.handle = newHandle;
        // The first change skips the cooldown because the initial value is zero.
        profile.handleChangedAt = uint64(block.timestamp);

        emit HandleChanged(msg.sender, oldHandle, newHandle);
    }

    /// @inheritdoc IUserRegistry
    function isValidHandle(bytes32 handle) public pure override returns (bool valid) {
        return _isValidHandle(handle);
    }

    /// @inheritdoc IUserRegistry
    function profileOf(address wallet) external view override returns (Profile memory profile) {
        return profiles[wallet];
    }

    /// @inheritdoc IUserRegistry
    function addressOfHandle(bytes32 handle) external view override returns (address wallet) {
        return handleOwner[handle];
    }

    /// @inheritdoc IUserRegistry
    function isRegistered(address wallet) external view override returns (bool registered) {
        return profiles[wallet].registeredAt != 0;
    }

    /// @inheritdoc IUserRegistry
    function registeredAt(address wallet) external view override returns (uint64 timestamp) {
        return profiles[wallet].registeredAt;
    }

    /// @notice Validate every byte of a canonical, right-zero-padded ASCII handle.
    /// @dev Scans all 32 bytes so nonzero bytes after padding are always rejected.
    /// @param handle Handle to validate.
    /// @return valid Whether length, character set, and padding are valid.
    function _isValidHandle(bytes32 handle) internal pure returns (bool valid) {
        uint256 length;
        bool padding;
        for (uint256 i = 0; i < 32; i++) {
            bytes1 character = handle[i];
            if (character == bytes1(0)) {
                padding = true;
            } else {
                if (padding) return false;
                if (
                    !(
                        (character >= 0x61 && character <= 0x7a)
                            || (character >= 0x30 && character <= 0x39)
                            || character == 0x5f
                    )
                ) return false;
                length += 1;
                if (length > MAX_HANDLE_LENGTH) return false;
            }
        }
        return length >= MIN_HANDLE_LENGTH;
    }

    /// @notice Enforce byte limits on both mutable profile strings.
    /// @dev Empty strings are valid; contents and URI schemes are unrestricted.
    /// @param displayName Display name to validate.
    /// @param metadataURI Metadata URI to validate.
    function _validateFields(string calldata displayName, string calldata metadataURI) internal pure {
        if (
            bytes(displayName).length > MAX_DISPLAY_NAME_BYTES
                || bytes(metadataURI).length > MAX_METADATA_URI_BYTES
        ) revert FieldTooLong();
    }
}
