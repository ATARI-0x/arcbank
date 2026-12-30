// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title IUserRegistry
/// @notice Shared interface for permanent, self-managed wallet profiles.
/// @dev Handles are left-aligned lowercase ASCII, zero-padded on the right.
interface IUserRegistry {
    /// @notice Public profile belonging to a single wallet.
    /// @param registeredAt Registration timestamp; zero for an unregistered wallet.
    /// @param handleChangedAt Last handle-change timestamp; zero until the first change.
    /// @param handle Unique handle containing 3 to 20 characters from a-z, 0-9, and underscore.
    /// @param displayName Display name containing at most 32 bytes; may be empty.
    /// @param metadataURI Metadata location containing at most 128 bytes; may be empty.
    struct Profile {
        uint64 registeredAt;
        uint64 handleChangedAt;
        bytes32 handle;
        string displayName;
        string metadataURI;
    }

    /// @notice The caller already has a permanent profile.
    error AlreadyRegistered();
    /// @notice The caller has not registered a profile.
    error NotRegistered();
    /// @notice A handle has an invalid length, character, or padding sequence.
    error InvalidHandle();
    /// @notice The requested handle is currently claimed.
    error HandleTaken();
    /// @notice A supplied profile string exceeds its byte limit.
    error FieldTooLong();
    /// @notice The requested handle equals the caller's current handle.
    error HandleUnchanged();
    /// @notice Another handle change is not yet allowed.
    /// @param availableAt Earliest timestamp at which another change is allowed.
    error HandleChangeCooldown(uint64 availableAt);

    /// @notice A wallet registered its permanent profile.
    /// @param wallet Wallet that registered.
    /// @param handle Handle claimed by the wallet.
    /// @param registeredAt Immutable registration timestamp.
    event Registered(address indexed wallet, bytes32 indexed handle, uint64 registeredAt);

    /// @notice A wallet updated its display name and metadata URI.
    /// @param wallet Wallet whose profile was updated.
    event ProfileUpdated(address indexed wallet);

    /// @notice A wallet released its old handle and claimed a new one.
    /// @param wallet Wallet changing its handle.
    /// @param oldHandle Released handle, immediately available for reuse.
    /// @param newHandle Newly claimed handle.
    event HandleChanged(address indexed wallet, bytes32 indexed oldHandle, bytes32 indexed newHandle);

    /// @notice Register a profile for the caller only.
    /// @dev Reverts with AlreadyRegistered, InvalidHandle, HandleTaken, or FieldTooLong.
    /// @param handle Valid, unclaimed handle to claim.
    /// @param displayName Display name, at most 32 bytes.
    /// @param metadataURI Metadata URI, at most 128 bytes; no URI scheme is enforced.
    function register(bytes32 handle, string calldata displayName, string calldata metadataURI) external;

    /// @notice Replace the caller's display name and metadata URI.
    /// @dev Reverts with NotRegistered or FieldTooLong. Empty strings are allowed.
    /// @param displayName Replacement display name, at most 32 bytes.
    /// @param metadataURI Replacement metadata URI, at most 128 bytes.
    function updateProfile(string calldata displayName, string calldata metadataURI) external;

    /// @notice Release the caller's current handle and claim another.
    /// @dev The first change is immediate; subsequent changes require 30 days.
    /// Reverts with NotRegistered, InvalidHandle, HandleUnchanged, HandleTaken,
    /// or HandleChangeCooldown.
    /// @param newHandle Valid, unclaimed handle distinct from the current handle.
    function changeHandle(bytes32 newHandle) external;

    /// @notice Check handle length, allowed ASCII characters, and canonical padding.
    /// @param handle Handle to validate.
    /// @return valid Whether the handle is valid.
    function isValidHandle(bytes32 handle) external pure returns (bool valid);

    /// @notice Read a wallet's complete profile.
    /// @param wallet Wallet to query.
    /// @return profile Stored profile, or zero values and empty strings if unregistered.
    function profileOf(address wallet) external view returns (Profile memory profile);

    /// @notice Resolve a handle without requiring it to be valid or claimed.
    /// @param handle Handle to resolve.
    /// @return wallet Owner, or the zero address if unclaimed.
    function addressOfHandle(bytes32 handle) external view returns (address wallet);

    /// @notice Read the reverse handle ownership mapping.
    /// @param handle Handle to query.
    /// @return wallet Owner, or the zero address if unclaimed.
    function handleOwner(bytes32 handle) external view returns (address wallet);

    /// @notice Determine whether a wallet has registered.
    /// @param wallet Wallet to query.
    /// @return registered Whether the wallet has a profile.
    function isRegistered(address wallet) external view returns (bool registered);

    /// @notice Read a wallet's immutable registration timestamp.
    /// @param wallet Wallet to query.
    /// @return timestamp Registration timestamp, or zero if unregistered.
    function registeredAt(address wallet) external view returns (uint64 timestamp);

    /// @notice Read the number of registered wallets.
    /// @return count Total permanent profiles.
    function totalUsers() external view returns (uint256 count);

    /// @notice Read the interval between handle changes after the first change.
    /// @return interval Cooldown in seconds: 30 days.
    function HANDLE_CHANGE_COOLDOWN() external view returns (uint64 interval);

    /// @notice Read the maximum display name byte length.
    /// @return length Maximum length: 32 bytes.
    function MAX_DISPLAY_NAME_BYTES() external view returns (uint256 length);

    /// @notice Read the maximum metadata URI byte length.
    /// @return length Maximum length: 128 bytes.
    function MAX_METADATA_URI_BYTES() external view returns (uint256 length);

    /// @notice Read the minimum handle character count.
    /// @return length Minimum length: 3 characters.
    function MIN_HANDLE_LENGTH() external view returns (uint256 length);

    /// @notice Read the maximum handle character count.
    /// @return length Maximum length: 20 characters.
    function MAX_HANDLE_LENGTH() external view returns (uint256 length);
}
