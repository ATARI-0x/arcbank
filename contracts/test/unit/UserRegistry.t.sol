// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {UserRegistry} from "../../UserRegistry.sol";
import {IUserRegistry} from "../../interfaces/IUserRegistry.sol";

/// @notice Unit tests for UserRegistry. No USDC is involved, so ArcTestBase is not needed.
contract UserRegistryTest is Test {
    UserRegistry internal reg;

    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");

    bytes32 internal constant H_ALICE = "alice";
    bytes32 internal constant H_BOB = "bob_99";
    bytes32 internal constant H_NEW = "alice_new";
    bytes32 internal constant H_NEW2 = "alice_newer";

    uint256 internal constant T0 = 1_700_000_000;

    function setUp() public {
        vm.warp(T0);
        reg = new UserRegistry();
    }

    // ---------------------------------------------------------------- helpers

    function _str(uint256 n) internal pure returns (string memory) {
        bytes memory b = new bytes(n);
        for (uint256 i = 0; i < n; i++) b[i] = "x";
        return string(b);
    }

    function _register(address who, bytes32 handle) internal {
        vm.prank(who);
        reg.register(handle, "Name", "ipfs://meta");
    }

    // ------------------------------------------------------------ constants

    function test_Constants() public view {
        assertEq(reg.HANDLE_CHANGE_COOLDOWN(), 30 days);
        assertEq(reg.MAX_DISPLAY_NAME_BYTES(), 32);
        assertEq(reg.MAX_METADATA_URI_BYTES(), 128);
        assertEq(reg.MIN_HANDLE_LENGTH(), 3);
        assertEq(reg.MAX_HANDLE_LENGTH(), 20);
        assertEq(reg.totalUsers(), 0);
    }

    // ------------------------------------------------------------- register

    function test_Register_StoresProfile() public {
        vm.prank(alice);
        reg.register(H_ALICE, "Alice", "ipfs://alice");

        IUserRegistry.Profile memory p = reg.profileOf(alice);
        assertEq(p.registeredAt, uint64(T0));
        assertEq(p.handleChangedAt, 0);
        assertEq(p.handle, H_ALICE);
        assertEq(p.displayName, "Alice");
        assertEq(p.metadataURI, "ipfs://alice");

        assertEq(reg.registeredAt(alice), uint64(block.timestamp));
        assertEq(reg.totalUsers(), 1);
        assertEq(reg.addressOfHandle(H_ALICE), alice);
        assertEq(reg.handleOwner(H_ALICE), alice);
        assertTrue(reg.isRegistered(alice));
        assertFalse(reg.isRegistered(bob));
    }

    function test_Register_EmitsRegistered() public {
        vm.expectEmit(true, true, false, true, address(reg));
        emit IUserRegistry.Registered(alice, H_ALICE, uint64(T0));
        vm.prank(alice);
        reg.register(H_ALICE, "Alice", "");
    }

    function test_Register_UsesCurrentTimestamp() public {
        vm.warp(T0 + 12345);
        _register(alice, H_ALICE);
        assertEq(reg.registeredAt(alice), uint64(T0 + 12345));
    }

    function test_Register_MultipleUsersCountedSeparately() public {
        _register(alice, H_ALICE);
        _register(bob, H_BOB);
        assertEq(reg.totalUsers(), 2);
        assertEq(reg.addressOfHandle(H_BOB), bob);
    }

    function test_Register_EmptyStringsAllowed() public {
        vm.prank(alice);
        reg.register(H_ALICE, "", "");
        IUserRegistry.Profile memory p = reg.profileOf(alice);
        assertEq(bytes(p.displayName).length, 0);
        assertEq(bytes(p.metadataURI).length, 0);
        assertTrue(reg.isRegistered(alice));
    }

    function test_Revert_Register_AlreadyRegistered() public {
        _register(alice, H_ALICE);
        vm.prank(alice);
        vm.expectRevert(IUserRegistry.AlreadyRegistered.selector);
        reg.register("another", "x", "y");
        assertEq(reg.totalUsers(), 1);
    }

    function test_Revert_Register_AlreadyRegisteredSameHandle() public {
        _register(alice, H_ALICE);
        vm.prank(alice);
        vm.expectRevert(IUserRegistry.AlreadyRegistered.selector);
        reg.register(H_ALICE, "x", "y");
    }

    function test_Revert_Register_HandleTaken() public {
        _register(alice, H_ALICE);
        vm.prank(bob);
        vm.expectRevert(IUserRegistry.HandleTaken.selector);
        reg.register(H_ALICE, "Bob", "");
        assertFalse(reg.isRegistered(bob));
        assertEq(reg.totalUsers(), 1);
        assertEq(reg.addressOfHandle(H_ALICE), alice);
    }

    function test_Revert_Register_InvalidHandle() public {
        vm.prank(alice);
        vm.expectRevert(IUserRegistry.InvalidHandle.selector);
        reg.register("AB", "", "");
    }

    function test_Revert_Register_InvalidHandleBeforeFieldTooLong() public {
        string memory big = _str(33);
        vm.prank(alice);
        vm.expectRevert(IUserRegistry.InvalidHandle.selector);
        reg.register("ab", big, "");
    }

    // ------------------------------------------------------ handle validation

    function test_IsValidHandle_LengthBoundaries() public view {
        assertFalse(reg.isValidHandle("ab"), "len 2");
        assertTrue(reg.isValidHandle("abc"), "len 3");
        assertTrue(reg.isValidHandle("abcdefghijklmnopqrst"), "len 20");
        assertFalse(reg.isValidHandle("abcdefghijklmnopqrstu"), "len 21");
        assertFalse(reg.isValidHandle("abcdefghijklmnopqrstuvwxyzabcdef"), "len 32");
        assertFalse(reg.isValidHandle("a"), "len 1");
    }

    function test_IsValidHandle_InvalidCharacters() public view {
        assertFalse(reg.isValidHandle("Alice"), "uppercase");
        assertFalse(reg.isValidHandle("aliCe"), "mid uppercase");
        assertFalse(reg.isValidHandle("ali-ce"), "dash");
        assertFalse(reg.isValidHandle("ali.ce"), "dot");
        assertFalse(reg.isValidHandle("ali@ce"), "at");
        assertFalse(reg.isValidHandle("al ce"), "space");
        assertFalse(reg.isValidHandle(" alice"), "leading space");
        assertFalse(reg.isValidHandle("alice "), "trailing space");
        assertFalse(reg.isValidHandle("ali\xc3\xa9"), "non-ascii");
        // chars adjacent to the allowed ranges
        assertFalse(reg.isValidHandle("ab/"), "0x2f");
        assertFalse(reg.isValidHandle("ab:"), "0x3a");
        assertFalse(reg.isValidHandle("ab`"), "0x60");
        assertFalse(reg.isValidHandle("ab{"), "0x7b");
        assertFalse(reg.isValidHandle("ab@"), "0x40");
        assertFalse(reg.isValidHandle("ab["), "0x5b");
        assertFalse(reg.isValidHandle("ab^"), "0x5e");
    }

    function test_IsValidHandle_PaddingRules() public view {
        assertFalse(reg.isValidHandle("ab\x00cd"), "embedded zero");
        assertFalse(reg.isValidHandle("abc\x00d"), "char after padding");
        assertFalse(reg.isValidHandle(bytes32(0)), "all zero");
        // nonzero byte at the very last position after zero padding
        bytes32 tail = bytes32(uint256(0x61)) | bytes32("abc");
        assertFalse(reg.isValidHandle(tail), "last byte nonzero");
        // leading zero byte
        assertFalse(reg.isValidHandle(bytes32(uint256(0x616263) << 8)), "leading zero");
        assertFalse(reg.isValidHandle(bytes32(uint256(0x616263))), "right-aligned");
    }

    function test_IsValidHandle_UnderscoreAndDigitsValid() public view {
        assertTrue(reg.isValidHandle("___"));
        assertTrue(reg.isValidHandle("123"));
        assertTrue(reg.isValidHandle("a_1"));
        assertTrue(reg.isValidHandle("0123456789_abcdefxyz"));
        assertTrue(reg.isValidHandle("_a_"));
        assertTrue(reg.isValidHandle("xyz"));
        assertTrue(reg.isValidHandle("az09_"));
    }

    function test_Revert_Register_InvalidHandles() public {
        bytes32[8] memory bad = [
            bytes32(0), bytes32("ab"), bytes32("Alice"), bytes32("a b c"),
            bytes32("abcdefghijklmnopqrstu"), bytes32("ab\x00cd"), bytes32("ab-"), bytes32("ABC")
        ];
        for (uint256 i = 0; i < bad.length; i++) {
            vm.prank(alice);
            vm.expectRevert(IUserRegistry.InvalidHandle.selector);
            reg.register(bad[i], "", "");
        }
        assertEq(reg.totalUsers(), 0);
    }

    function test_Register_AcceptsBoundaryHandles() public {
        _register(alice, "abc");
        _register(bob, "abcdefghijklmnopqrst");
        _register(carol, "_0_");
        assertEq(reg.totalUsers(), 3);
    }

    // ---------------------------------------------------------- field limits

    function test_Register_FieldLimitsExactlyAtMax() public {
        string memory n32 = _str(32);
        string memory u128 = _str(128);
        vm.prank(alice);
        reg.register(H_ALICE, n32, u128);
        IUserRegistry.Profile memory p = reg.profileOf(alice);
        assertEq(bytes(p.displayName).length, 32);
        assertEq(bytes(p.metadataURI).length, 128);
    }

    function test_Revert_Register_DisplayName33() public {
        string memory n33 = _str(33);
        vm.prank(alice);
        vm.expectRevert(IUserRegistry.FieldTooLong.selector);
        reg.register(H_ALICE, n33, "");
    }

    function test_Revert_Register_Uri129() public {
        string memory u129 = _str(129);
        vm.prank(alice);
        vm.expectRevert(IUserRegistry.FieldTooLong.selector);
        reg.register(H_ALICE, "", u129);
    }

    function test_Register_MultibyteNameCountsBytes() public {
        // 16 two-byte chars = 32 bytes OK; 17 = 34 bytes too long
        bytes memory ok = new bytes(32);
        for (uint256 i = 0; i < 16; i++) {
            ok[2 * i] = 0xc3;
            ok[2 * i + 1] = 0xa9;
        }
        vm.prank(alice);
        reg.register(H_ALICE, string(ok), "");
        bytes memory bad = bytes.concat(ok, hex"c3a9");
        vm.prank(bob);
        vm.expectRevert(IUserRegistry.FieldTooLong.selector);
        reg.register(H_BOB, string(bad), "");
    }

    // ---------------------------------------------------------- updateProfile

    function test_UpdateProfile_Success() public {
        _register(alice, H_ALICE);
        vm.warp(T0 + 5 days);
        vm.prank(alice);
        reg.updateProfile("New Name", "https://x.y/z");

        IUserRegistry.Profile memory p = reg.profileOf(alice);
        assertEq(p.displayName, "New Name");
        assertEq(p.metadataURI, "https://x.y/z");
        assertEq(p.handle, H_ALICE);
        assertEq(p.registeredAt, uint64(T0));
        assertEq(p.handleChangedAt, 0);
        assertEq(reg.totalUsers(), 1);
    }

    function test_UpdateProfile_EmitsEvent() public {
        _register(alice, H_ALICE);
        vm.expectEmit(true, false, false, true, address(reg));
        emit IUserRegistry.ProfileUpdated(alice);
        vm.prank(alice);
        reg.updateProfile("a", "b");
    }

    function test_UpdateProfile_EmptyAllowed() public {
        _register(alice, H_ALICE);
        vm.prank(alice);
        reg.updateProfile("", "");
        IUserRegistry.Profile memory p = reg.profileOf(alice);
        assertEq(bytes(p.displayName).length, 0);
        assertEq(bytes(p.metadataURI).length, 0);
    }

    function test_UpdateProfile_MaxBoundaries() public {
        _register(alice, H_ALICE);
        string memory n32 = _str(32);
        string memory u128 = _str(128);
        vm.prank(alice);
        reg.updateProfile(n32, u128);
        assertEq(bytes(reg.profileOf(alice).displayName).length, 32);
        assertEq(bytes(reg.profileOf(alice).metadataURI).length, 128);
    }

    function test_Revert_UpdateProfile_NotRegistered() public {
        vm.prank(alice);
        vm.expectRevert(IUserRegistry.NotRegistered.selector);
        reg.updateProfile("a", "b");
    }

    function test_Revert_UpdateProfile_FieldTooLong() public {
        _register(alice, H_ALICE);
        string memory n33 = _str(33);
        string memory u129 = _str(129);
        vm.startPrank(alice);
        vm.expectRevert(IUserRegistry.FieldTooLong.selector);
        reg.updateProfile(n33, "");
        vm.expectRevert(IUserRegistry.FieldTooLong.selector);
        reg.updateProfile("", u129);
        vm.stopPrank();
        assertEq(reg.profileOf(alice).displayName, "Name");
        assertEq(reg.profileOf(alice).metadataURI, "ipfs://meta");
    }

    // ----------------------------------------------------------- changeHandle

    function test_ChangeHandle_FirstChangeImmediate() public {
        _register(alice, H_ALICE);
        vm.prank(alice);
        reg.changeHandle(H_NEW); // same block as registration

        IUserRegistry.Profile memory p = reg.profileOf(alice);
        assertEq(p.handle, H_NEW);
        assertEq(p.handleChangedAt, uint64(T0));
        assertEq(p.registeredAt, uint64(T0));
        assertEq(reg.addressOfHandle(H_NEW), alice);
        assertEq(reg.addressOfHandle(H_ALICE), address(0));
        assertEq(reg.handleOwner(H_ALICE), address(0));
        assertEq(reg.totalUsers(), 1);
    }

    function test_ChangeHandle_EmitsEvent() public {
        _register(alice, H_ALICE);
        vm.expectEmit(true, true, true, true, address(reg));
        emit IUserRegistry.HandleChanged(alice, H_ALICE, H_NEW);
        vm.prank(alice);
        reg.changeHandle(H_NEW);
    }

    function test_ChangeHandle_SecondChangeBlockedUntilExactly30Days() public {
        _register(alice, H_ALICE);
        vm.warp(T0 + 10 days);
        vm.prank(alice);
        reg.changeHandle(H_NEW);
        uint64 changedAt = uint64(T0 + 10 days);
        uint64 availableAt = changedAt + 30 days;

        // immediately
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(IUserRegistry.HandleChangeCooldown.selector, availableAt));
        reg.changeHandle(H_NEW2);

        // one second before the boundary
        vm.warp(availableAt - 1);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(IUserRegistry.HandleChangeCooldown.selector, availableAt));
        reg.changeHandle(H_NEW2);

        // state untouched by the failed attempts
        assertEq(reg.profileOf(alice).handle, H_NEW);
        assertEq(reg.profileOf(alice).handleChangedAt, changedAt);

        // exactly at the boundary
        vm.warp(availableAt);
        vm.prank(alice);
        reg.changeHandle(H_NEW2);
        assertEq(reg.profileOf(alice).handle, H_NEW2);
        assertEq(reg.profileOf(alice).handleChangedAt, availableAt);
        assertEq(reg.addressOfHandle(H_NEW), address(0));
        assertEq(reg.addressOfHandle(H_NEW2), alice);
    }

    function test_ChangeHandle_CooldownRestartsAfterEachChange() public {
        _register(alice, H_ALICE);
        vm.prank(alice);
        reg.changeHandle(H_NEW);
        vm.warp(T0 + 30 days);
        vm.prank(alice);
        reg.changeHandle(H_NEW2);
        // third change must wait another 30 days from the second
        vm.warp(T0 + 59 days);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(IUserRegistry.HandleChangeCooldown.selector, uint64(T0 + 60 days)));
        reg.changeHandle("third_handle");
        vm.warp(T0 + 60 days);
        vm.prank(alice);
        reg.changeHandle("third_handle");
        assertEq(reg.profileOf(alice).handle, bytes32("third_handle"));
    }

    function test_ChangeHandle_CooldownIsPerWallet() public {
        _register(alice, H_ALICE);
        _register(bob, H_BOB);
        vm.prank(alice);
        reg.changeHandle(H_NEW);
        vm.prank(bob);
        reg.changeHandle("bob_new"); // bob's first change is unaffected by alice's
        assertEq(reg.addressOfHandle("bob_new"), bob);
    }

    function test_ChangeHandle_OldHandleReleasedImmediately() public {
        _register(alice, H_ALICE);
        vm.prank(alice);
        reg.changeHandle(H_NEW);
        // bob can claim the released handle in the same block, via register...
        _register(bob, H_ALICE);
        assertEq(reg.addressOfHandle(H_ALICE), bob);
        assertEq(reg.profileOf(bob).handle, H_ALICE);
        // ...and alice cannot take it back
        vm.warp(T0 + 31 days);
        vm.prank(alice);
        vm.expectRevert(IUserRegistry.HandleTaken.selector);
        reg.changeHandle(H_ALICE);
    }

    function test_ChangeHandle_OldHandleClaimableViaChangeByOtherWallet() public {
        _register(alice, H_ALICE);
        _register(bob, H_BOB);
        vm.prank(alice);
        reg.changeHandle(H_NEW);
        vm.prank(bob);
        reg.changeHandle(H_ALICE);
        assertEq(reg.addressOfHandle(H_ALICE), bob);
        assertEq(reg.addressOfHandle(H_BOB), address(0));
        assertEq(reg.addressOfHandle(H_NEW), alice);
    }

    function test_Revert_ChangeHandle_NotRegistered() public {
        vm.prank(alice);
        vm.expectRevert(IUserRegistry.NotRegistered.selector);
        reg.changeHandle(H_NEW);
    }

    function test_Revert_ChangeHandle_NotRegisteredTakesPriorityOverInvalid() public {
        vm.prank(alice);
        vm.expectRevert(IUserRegistry.NotRegistered.selector);
        reg.changeHandle("A");
    }

    function test_Revert_ChangeHandle_InvalidHandle() public {
        _register(alice, H_ALICE);
        vm.startPrank(alice);
        vm.expectRevert(IUserRegistry.InvalidHandle.selector);
        reg.changeHandle(bytes32(0));
        vm.expectRevert(IUserRegistry.InvalidHandle.selector);
        reg.changeHandle("AB");
        vm.expectRevert(IUserRegistry.InvalidHandle.selector);
        reg.changeHandle("ab\x00cd");
        vm.expectRevert(IUserRegistry.InvalidHandle.selector);
        reg.changeHandle("abcdefghijklmnopqrstu");
        vm.stopPrank();
        assertEq(reg.profileOf(alice).handle, H_ALICE);
        assertEq(reg.profileOf(alice).handleChangedAt, 0);
    }

    function test_Revert_ChangeHandle_HandleUnchanged() public {
        _register(alice, H_ALICE);
        vm.prank(alice);
        vm.expectRevert(IUserRegistry.HandleUnchanged.selector);
        reg.changeHandle(H_ALICE);
    }

    function test_Revert_ChangeHandle_HandleTaken() public {
        _register(alice, H_ALICE);
        _register(bob, H_BOB);
        vm.prank(alice);
        vm.expectRevert(IUserRegistry.HandleTaken.selector);
        reg.changeHandle(H_BOB);
        assertEq(reg.profileOf(alice).handle, H_ALICE);
        assertEq(reg.addressOfHandle(H_BOB), bob);
    }

    function test_Revert_ChangeHandle_HandleTakenReportedBeforeCooldown() public {
        _register(alice, H_ALICE);
        _register(bob, H_BOB);
        vm.prank(alice);
        reg.changeHandle(H_NEW);
        vm.prank(alice);
        vm.expectRevert(IUserRegistry.HandleTaken.selector);
        reg.changeHandle(H_BOB);
    }

    // --------------------------------------------------------- authorization

    function test_Unauthorized_UpdateOnlyAffectsCaller() public {
        _register(alice, H_ALICE);
        _register(bob, H_BOB);
        vm.prank(alice);
        reg.updateProfile("Alice2", "uri2");

        IUserRegistry.Profile memory pb = reg.profileOf(bob);
        assertEq(pb.displayName, "Name");
        assertEq(pb.metadataURI, "ipfs://meta");
        assertEq(pb.handle, H_BOB);
        assertEq(reg.profileOf(alice).displayName, "Alice2");
    }

    function test_Unauthorized_ChangeHandleOnlyAffectsCaller() public {
        _register(alice, H_ALICE);
        _register(bob, H_BOB);
        vm.prank(alice);
        reg.changeHandle(H_NEW);
        IUserRegistry.Profile memory pb = reg.profileOf(bob);
        assertEq(pb.handle, H_BOB);
        assertEq(pb.handleChangedAt, 0);
        assertEq(reg.addressOfHandle(H_BOB), bob);
    }

    function test_Unauthorized_UnregisteredCannotModify() public {
        _register(alice, H_ALICE);
        vm.startPrank(carol);
        vm.expectRevert(IUserRegistry.NotRegistered.selector);
        reg.updateProfile("hax", "hax");
        vm.expectRevert(IUserRegistry.NotRegistered.selector);
        reg.changeHandle(H_NEW);
        vm.stopPrank();
        assertFalse(reg.isRegistered(carol));
        assertEq(reg.profileOf(alice).displayName, "Name");
        assertEq(reg.addressOfHandle(H_ALICE), alice);
    }

    function test_Unauthorized_RegisterCannotOverwriteOthersProfile() public {
        _register(alice, H_ALICE);
        vm.prank(bob);
        vm.expectRevert(IUserRegistry.HandleTaken.selector);
        reg.register(H_ALICE, "bob", "bob");
        assertEq(reg.profileOf(alice).displayName, "Name");
        assertEq(reg.addressOfHandle(H_ALICE), alice);
    }

    // ------------------------------------------------ permanence / immutability

    function test_RegisteredAtImmutableAcrossUpdatesAndHandleChanges() public {
        _register(alice, H_ALICE);
        vm.warp(T0 + 1 days);
        vm.prank(alice);
        reg.updateProfile("x", "y");
        vm.warp(T0 + 2 days);
        vm.prank(alice);
        reg.changeHandle(H_NEW);
        vm.warp(T0 + 40 days);
        vm.prank(alice);
        reg.changeHandle(H_NEW2);
        vm.prank(alice);
        reg.updateProfile("", "");

        assertEq(reg.registeredAt(alice), uint64(T0));
        assertEq(reg.profileOf(alice).registeredAt, uint64(T0));
        assertTrue(reg.isRegistered(alice));
        assertEq(reg.totalUsers(), 1);
    }

    function test_NoDeleteFunctionExists() public {
        // Probe common removal selectors; none may exist (fallback-less contract reverts).
        string[6] memory sigs = [
            "deleteProfile()", "unregister()", "deregister()", "remove()", "deleteAccount()", "releaseHandle()"
        ];
        _register(alice, H_ALICE);
        for (uint256 i = 0; i < sigs.length; i++) {
            vm.prank(alice);
            (bool ok,) = address(reg).call(abi.encodeWithSignature(sigs[i]));
            assertFalse(ok, sigs[i]);
        }
        assertTrue(reg.isRegistered(alice));
        assertEq(reg.totalUsers(), 1);
    }

    function test_ProfileOf_UnregisteredIsAllZero() public view {
        IUserRegistry.Profile memory p = reg.profileOf(carol);
        assertEq(p.registeredAt, 0);
        assertEq(p.handleChangedAt, 0);
        assertEq(p.handle, bytes32(0));
        assertEq(bytes(p.displayName).length, 0);
        assertEq(bytes(p.metadataURI).length, 0);
        assertEq(reg.registeredAt(carol), 0);
        assertFalse(reg.isRegistered(carol));
        assertEq(reg.addressOfHandle(H_ALICE), address(0));
    }

    // ------------------------------------------------------------------- ETH

    function test_NoReceiveOrPayable_EthSendReverts() public {
        vm.deal(alice, 10 ether);
        vm.startPrank(alice);
        (bool ok1,) = address(reg).call{value: 1 ether}("");
        assertFalse(ok1, "plain transfer");
        (bool ok2,) = address(reg).call{value: 1 ether}(hex"deadbeef");
        assertFalse(ok2, "unknown selector with value");
        (bool ok3,) = address(reg).call{value: 1 wei}(abi.encodeCall(reg.updateProfile, ("a", "b")));
        assertFalse(ok3, "non-payable fn with value");
        (bool ok4,) = address(reg).call{value: 1 wei}(abi.encodeCall(reg.register, (H_ALICE, "a", "b")));
        assertFalse(ok4, "register with value");
        vm.stopPrank();
        assertEq(address(reg).balance, 0);
        assertEq(alice.balance, 10 ether);
        assertFalse(reg.isRegistered(alice));
    }

    function test_HoldsZeroBalanceAfterActivity() public {
        _register(alice, H_ALICE);
        vm.prank(alice);
        reg.changeHandle(H_NEW);
        assertEq(address(reg).balance, 0);
    }
}
