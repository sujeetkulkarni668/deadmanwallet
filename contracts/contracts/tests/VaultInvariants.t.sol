// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";

import {VaultFixture} from "./VaultFixture.t.sol";
import {InheritanceVault} from "../InheritanceVault.sol";
import {MockERC20} from "../test-support/MockERC20.sol";

/// @notice Random sequences of lifecycle actions. Every call is wrapped so reverts are expected and ignored; the
///         invariants are what matter. Covers A17 (invariants I1, I2, I3, I5, I6, I8 and I9). Not executed yet.
contract VaultHandler is Test {
    InheritanceVault public vault;
    address public owner;
    MockERC20 public token;
    address[3] public guardians;
    address[3] public bens;

    bool public sawFinalize;
    uint256 public ghostEthSnapshot;
    uint256 public ghostTokenSnapshot;

    constructor(InheritanceVault v, address owner_, address[3] memory g, address[3] memory b, MockERC20 token_) {
        vault = v;
        owner = owner_;
        guardians = g;
        bens = b;
        token = token_;
    }

    function warp(uint256 secs) external {
        vm.warp(block.timestamp + bound(secs, 0, 45 days));
    }

    function checkIn() external {
        vm.prank(owner);
        try vault.checkIn() {} catch {}
    }

    function cancel() external {
        vm.prank(owner);
        try vault.cancelInheritance() {} catch {}
    }

    function approve(uint256 i) external {
        uint64 round = vault.reviewRound();
        vm.prank(guardians[i % 3]);
        try vault.approve(round) {} catch {}
    }

    function finalize() external {
        try vault.finalize() {
            if (!sawFinalize) {
                sawFinalize = true;
                ghostEthSnapshot = vault.ethSnapshot();
                ghostTokenSnapshot = vault.tokenInfo(address(token)).snapshot;
            }
        } catch {}
    }

    function claim(uint256 i) external {
        address b = bens[i % 3];
        vm.prank(b);
        try vault.claimETH() {} catch {}
        vm.prank(b);
        try vault.claimToken(address(token)) {} catch {}
    }

    function ownerWithdraw(uint256 amount) external {
        vm.prank(owner);
        try vault.withdrawETH(bound(amount, 1, 1 ether)) {} catch {}
    }

    function depositEth(uint256 amount) external {
        uint256 value = bound(amount, 1, 5 ether);
        vm.deal(address(this), value);
        (bool ok,) = address(vault).call{value: value}("");
        if (!ok) return;
    }

    function donateToken(uint256 amount) external {
        token.mint(address(vault), bound(amount, 1, 100e18));
    }
}

contract VaultInvariantTest is VaultFixture {
    VaultHandler internal handler;

    function setUp() public override {
        super.setUp();
        _configureAll();
        _fund(10 ether, 1000e18);
        handler = new VaultHandler(vault, owner, [g1, g2, g3], [b1, b2, b3], tokenA);
        targetContract(address(handler));
    }

    /// I1: execution only ever follows a recorded guardian quorum.
    function invariant_I1_executedImpliesQuorumWasRecorded() public {
        if (vault.executed()) assertTrue(vault.quorumReachedAt() != 0);
    }

    /// I2: once executed, the owner's recovery function can never succeed.
    function invariant_I2_ownerCannotRecoverAfterExecution() public {
        if (!vault.executed()) return;
        vm.prank(owner);
        (bool ok,) = address(vault).call(abi.encodeCall(InheritanceVault.checkIn, ()));
        assertFalse(ok);
        vm.prank(owner);
        (ok,) = address(vault).call(abi.encodeCall(InheritanceVault.cancelInheritance, ()));
        assertFalse(ok);
    }

    /// I3: nothing has been claimed before execution.
    function invariant_I3_noClaimsBeforeExecution() public {
        if (vault.executed()) return;
        assertEq(vault.ethClaimedTotal(), 0);
        assertEq(vault.tokenInfo(address(tokenA)).claimedTotal, 0);
    }

    /// I5: beneficiary basis points sum to exactly 10,000 (the handler never changes the list).
    function invariant_I5_allocationsAreComplete() public {
        (, uint16[] memory shares) = vault.beneficiaries();
        uint256 total;
        for (uint256 i = 0; i < shares.length; ++i) {
            total += shares[i];
        }
        assertTrue(shares.length == 0 || total == 10_000);
    }

    /// I6: per asset, the amount claimed never exceeds the snapshot.
    function invariant_I6_claimedNeverExceedsTheSnapshot() public {
        assertLe(vault.ethClaimedTotal(), vault.ethSnapshot());
        assertLe(vault.tokenInfo(address(tokenA)).claimedTotal, vault.tokenInfo(address(tokenA)).snapshot);
    }

    /// I8: snapshots never change after finalization, whatever happens to live balances.
    function invariant_I8_snapshotsNeverChange() public {
        if (!handler.sawFinalize()) return;
        assertEq(vault.ethSnapshot(), handler.ghostEthSnapshot());
        assertEq(vault.tokenInfo(address(tokenA)).snapshot, handler.ghostTokenSnapshot());
    }

    /// I9: the guardian set is empty or valid.
    function invariant_I9_guardianSetIsEmptyOrValid() public {
        assertTrue(vault.guardianCount() == 0 || vault.guardianConfigValid());
    }
}
