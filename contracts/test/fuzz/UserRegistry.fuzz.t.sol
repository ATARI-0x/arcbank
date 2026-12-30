// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {UserRegistry} from "../../UserRegistry.sol";
import {IUserRegistry} from "../../interfaces/IUserRegistry.sol";

/// @dev Independent reference implementation of the handle rules documented in IUserRegistry.
library HandleRef {
    function isValid(bytes32 h) internal pure returns (bool) {
        uint256 len = 0;
        // length = index of first zero byte (or 32)
        while (len < 32 && h[len] != 0) len++;
        if (len < 3 || len > 20) return false;
        // everything after the first zero must be zero
        for (uint256 i = len; i < 32; i++) {
            if (h[i] != 0) return false;
        }
        for (uint256 i = 0; i < len; i++) {
            uint8 c = uint8(h[i]);
            bool ok = (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c == 95;
            if (!ok) return false;
        }
        return true;
    }
}

contract UserRegistryFuzzTest is Test {
    UserRegistry internal reg;

    function setUp() public {
        vm.warp(1_700_000_000);
        reg = new UserRegistry();
    }

    /// Fully random 32 bytes (almost always invalid; checks no false positives).
    function testFuzz_IsValidHandle_RandomMatchesReference(bytes32 h) public view {
        assertEq(reg.isValidHandle(h), HandleRef.isValid(h));
    }

    /// Structured inputs: mostly-valid alphabet with optional injected junk, to hit both outcomes.
    function testFuzz_IsValidHandle_StructuredMatchesReference(
        uint256 seed,
        uint8 lenRaw,
        uint8 junkPos,
        uint8 junkVal,
        bool inject
    ) public view {
        bytes memory alpha = "abcdefghijklmnopqrstuvwxyz0123456789_";
        uint256 len = bound(lenRaw, 0, 32);
        bytes memory b = new bytes(32);
        for (uint256 i = 0; i < len; i++) {
            b[i] = alpha[uint256(keccak256(abi.encode(seed, i))) % alpha.length];
        }
        if (inject) b[junkPos % 32] = bytes1(junkVal);
        bytes32 h = bytes32(b);
        assertEq(reg.isValidHandle(h), HandleRef.isValid(h));
    }

    /// Any well-formed handle of length 3..20 is valid; any other length is invalid.
    function testFuzz_IsValidHandle_LengthWindow(uint256 seed, uint8 lenRaw) public view {
        bytes memory alpha = "abcdefghijklmnopqrstuvwxyz0123456789_";
        uint256 len = bound(lenRaw, 0, 32);
        bytes memory b = new bytes(32);
        for (uint256 i = 0; i < len; i++) {
            b[i] = alpha[uint256(keccak256(abi.encode(seed, i))) % alpha.length];
        }
        assertEq(reg.isValidHandle(bytes32(b)), len >= 3 && len <= 20);
    }

    /// Any single uppercase letter / symbol invalidates an otherwise valid handle.
    function testFuzz_IsValidHandle_SingleBadByteRejected(uint8 bad, uint8 pos) public view {
        vm.assume(!((bad >= 97 && bad <= 122) || (bad >= 48 && bad <= 57) || bad == 95 || bad == 0));
        bytes memory b = new bytes(32);
        for (uint256 i = 0; i < 10; i++) b[i] = "a";
        b[pos % 10] = bytes1(bad);
        assertFalse(reg.isValidHandle(bytes32(b)));
    }

    /// register succeeds iff handle valid and fields within limits; otherwise reverts.
    function testFuzz_Register_AcceptanceMatchesRules(
        address who,
        bytes32 h,
        uint8 nameLen,
        uint8 uriLen,
        uint40 ts
    ) public {
        vm.assume(who != address(0));
        ts = uint40(bound(ts, 1, type(uint40).max));
        vm.warp(ts);
        bytes memory n = new bytes(nameLen);
        bytes memory u = new bytes(uriLen);
        bool shouldOk = HandleRef.isValid(h) && nameLen <= 32 && uriLen <= 128;

        vm.prank(who);
        try reg.register(h, string(n), string(u)) {
            assertTrue(shouldOk, "accepted bad input");
            assertEq(reg.registeredAt(who), ts);
            assertEq(reg.addressOfHandle(h), who);
            assertEq(reg.totalUsers(), 1);
            assertEq(bytes(reg.profileOf(who).displayName).length, nameLen);
            assertEq(bytes(reg.profileOf(who).metadataURI).length, uriLen);
        } catch {
            assertFalse(shouldOk, "rejected good input");
            assertFalse(reg.isRegistered(who));
            assertEq(reg.totalUsers(), 0);
        }
    }

    /// Cooldown boundary holds for any first-change time and any offset.
    function testFuzz_ChangeHandle_CooldownBoundary(uint32 changeAt, uint32 offset) public {
        uint256 t1 = bound(changeAt, 1, type(uint32).max);
        uint256 dt = bound(offset, 0, 60 days);
        address a = makeAddr("fuzz-a");
        vm.warp(t1);
        vm.startPrank(a);
        reg.register("first_one", "", "");
        reg.changeHandle("second_one");
        vm.warp(t1 + dt);
        if (dt < 30 days) {
            vm.expectRevert(abi.encodeWithSelector(IUserRegistry.HandleChangeCooldown.selector, uint64(t1 + 30 days)));
            reg.changeHandle("third_one");
            assertEq(reg.profileOf(a).handle, bytes32("second_one"));
        } else {
            reg.changeHandle("third_one");
            assertEq(reg.profileOf(a).handle, bytes32("third_one"));
            assertEq(reg.addressOfHandle("second_one"), address(0));
        }
        vm.stopPrank();
        assertEq(reg.registeredAt(a), uint64(t1));
    }

    /// Updates by one wallet never touch another wallet's profile.
    function testFuzz_UpdateProfile_IsolatedPerWallet(string calldata name, string calldata uri) public {
        address a = makeAddr("fa");
        address b = makeAddr("fb");
        vm.prank(a);
        reg.register("handle_a", "A", "uriA");
        vm.prank(b);
        reg.register("handle_b", "B", "uriB");

        vm.prank(a);
        try reg.updateProfile(name, uri) {
            assertLe(bytes(name).length, 32);
            assertLe(bytes(uri).length, 128);
            assertEq(reg.profileOf(a).displayName, name);
            assertEq(reg.profileOf(a).metadataURI, uri);
        } catch {
            assertTrue(bytes(name).length > 32 || bytes(uri).length > 128);
            assertEq(reg.profileOf(a).displayName, "A");
        }
        IUserRegistry.Profile memory pb = reg.profileOf(b);
        assertEq(pb.displayName, "B");
        assertEq(pb.metadataURI, "uriB");
        assertEq(pb.handle, bytes32("handle_b"));
    }
}

/// @notice Handler driving random, bounded sequences against the registry from a small actor/handle pool.
contract UserRegistryHandler is Test {
    UserRegistry public reg;

    address[] public actors;
    bytes32[] public handles;

    mapping(address => uint64) public ghostRegisteredAt;
    mapping(address => bool) public ghostRegistered;
    uint256 public ghostCount;

    uint256 public okRegister;
    uint256 public okUpdate;
    uint256 public okChange;

    constructor(UserRegistry _reg) {
        reg = _reg;
        for (uint256 i = 0; i < 6; i++) {
            actors.push(makeAddr(string.concat("actor", vm.toString(i))));
        }
        handles = [
            bytes32("user_0"), bytes32("user_1"), bytes32("user_2"), bytes32("user_3"),
            bytes32("user_4"), bytes32("user_5"), bytes32("user_6"), bytes32("user_7"),
            bytes32("user_8"), bytes32("user_9")
        ];
    }

    function actorsLength() external view returns (uint256) {
        return actors.length;
    }

    function handlesLength() external view returns (uint256) {
        return handles.length;
    }

    function register(uint256 a, uint256 h, uint8 nameLen, uint8 uriLen) external {
        address who = actors[a % actors.length];
        bytes32 handle = handles[h % handles.length];
        vm.prank(who);
        try reg.register(handle, string(new bytes(nameLen % 40)), string(new bytes(uriLen))) {
            okRegister++;
            assertFalse(ghostRegistered[who], "double registration succeeded");
            ghostRegistered[who] = true;
            ghostRegisteredAt[who] = uint64(block.timestamp);
            ghostCount++;
        } catch {}
    }

    function updateProfile(uint256 a, uint8 nameLen, uint8 uriLen) external {
        address who = actors[a % actors.length];
        vm.prank(who);
        try reg.updateProfile(string(new bytes(nameLen % 40)), string(new bytes(uriLen))) {
            okUpdate++;
            assertTrue(ghostRegistered[who], "unregistered update succeeded");
        } catch {}
    }

    function changeHandle(uint256 a, uint256 h) external {
        address who = actors[a % actors.length];
        bytes32 handle = handles[h % handles.length];
        vm.prank(who);
        try reg.changeHandle(handle) {
            okChange++;
            assertTrue(ghostRegistered[who], "unregistered change succeeded");
        } catch {}
    }

    function warp(uint256 dt) external {
        vm.warp(block.timestamp + bound(dt, 0, 45 days));
    }

    function sendEth(uint256 a) external {
        address who = actors[a % actors.length];
        vm.deal(who, 1 ether);
        vm.prank(who);
        (bool ok,) = address(reg).call{value: 1 wei}("");
        assertFalse(ok, "registry accepted ETH");
    }
}

contract UserRegistryInvariantTest is Test {
    UserRegistry internal reg;
    UserRegistryHandler internal handler;

    function setUp() public {
        vm.warp(1_700_000_000);
        reg = new UserRegistry();
        handler = new UserRegistryHandler(reg);
        targetContract(address(handler));
        bytes4[] memory sels = new bytes4[](5);
        sels[0] = UserRegistryHandler.register.selector;
        sels[1] = UserRegistryHandler.updateProfile.selector;
        sels[2] = UserRegistryHandler.changeHandle.selector;
        sels[3] = UserRegistryHandler.warp.selector;
        sels[4] = UserRegistryHandler.sendEth.selector;
        targetSelector(FuzzSelector({addr: address(handler), selectors: sels}));
    }

    /// handleOwner[profile.handle] == wallet for every registered wallet.
    function invariant_RegisteredWalletOwnsItsHandle() public view {
        uint256 n = handler.actorsLength();
        for (uint256 i = 0; i < n; i++) {
            address w = handler.actors(i);
            IUserRegistry.Profile memory p = reg.profileOf(w);
            if (reg.isRegistered(w)) {
                assertEq(reg.handleOwner(p.handle), w, "handle owner mismatch");
                assertTrue(reg.isValidHandle(p.handle), "stored handle invalid");
            } else {
                assertEq(p.handle, bytes32(0));
                assertEq(p.registeredAt, 0);
            }
        }
    }

    /// Every claimed handle's owner is registered and currently holds that handle.
    function invariant_ClaimedHandleOwnerHoldsHandle() public view {
        uint256 n = handler.handlesLength();
        for (uint256 i = 0; i < n; i++) {
            bytes32 h = handler.handles(i);
            address owner = reg.handleOwner(h);
            if (owner != address(0)) {
                assertTrue(reg.isRegistered(owner));
                assertEq(reg.profileOf(owner).handle, h, "owner does not hold handle");
            }
        }
    }

    /// totalUsers equals the number of registered wallets (and ghost count).
    function invariant_TotalUsersEqualsRegisteredWallets() public view {
        uint256 n = handler.actorsLength();
        uint256 count;
        for (uint256 i = 0; i < n; i++) {
            if (reg.isRegistered(handler.actors(i))) count++;
        }
        assertEq(reg.totalUsers(), count);
        assertEq(reg.totalUsers(), handler.ghostCount());
    }

    /// Number of claimed handles equals totalUsers (handles are 1:1 with users, none leaked).
    function invariant_ClaimedHandlesEqualTotalUsers() public view {
        uint256 n = handler.handlesLength();
        uint256 claimed;
        for (uint256 i = 0; i < n; i++) {
            if (reg.handleOwner(handler.handles(i)) != address(0)) claimed++;
        }
        assertEq(claimed, reg.totalUsers());
    }

    /// registeredAt never changes once set.
    function invariant_RegisteredAtNeverChanges() public view {
        uint256 n = handler.actorsLength();
        for (uint256 i = 0; i < n; i++) {
            address w = handler.actors(i);
            assertEq(reg.registeredAt(w), handler.ghostRegisteredAt(w));
            assertEq(reg.isRegistered(w), handler.ghostRegistered(w));
        }
    }

    function invariant_NoEthHeld() public view {
        assertEq(address(reg).balance, 0);
    }
}
