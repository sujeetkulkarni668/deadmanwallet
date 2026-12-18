// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {VaultFixture} from "./VaultFixture.t.sol";
import {Stage, WrongStage, ZeroAddress} from "../VaultTypes.sol";
import {InheritanceVault} from "../InheritanceVault.sol";
import {GuardianModule} from "../GuardianModule.sol";

/// @notice Guardian rules, quorum, stale votes and collusion scenarios. Covers A4 to A8, A21 and the guardian parts
///         of A23. Not executed yet.
contract GuardiansTest is VaultFixture {
    function _many(uint256 n) internal pure returns (address[] memory r) {
        r = new address[](n);
        for (uint256 i = 0; i < n; ++i) {
            r[i] = address(uint160(0x7000 + i));
        }
    }

    // ------------------------------------------------------------------ set rules

    function test_validSetsAreAccepted() public {
        vm.prank(owner);
        vault.setGuardians(_arr(g1, g2, g3), 2);
        assertEq(vault.guardianCount(), 3);
        assertEq(uint256(vault.threshold()), 2);
        assertTrue(vault.isGuardian(g1));
        assertTrue(vault.guardianConfigValid());

        // seven guardians with the maximum threshold of six
        vm.prank(owner);
        vault.setGuardians(_many(7), 6);
        assertEq(vault.guardianCount(), 7);
        assertFalse(vault.isGuardian(g1)); // the previous set was fully replaced
    }

    function test_emptySetIsAllowedAndClearsTheOldOne() public {
        _setGuardians();
        uint64 roundBefore = vault.reviewRound();

        address[] memory none = new address[](0);
        vm.prank(owner);
        vault.setGuardians(none, 0);

        assertEq(vault.guardianCount(), 0);
        assertFalse(vault.isGuardian(g1));
        assertFalse(vault.guardianConfigValid());
        assertEq(uint256(vault.reviewRound()), uint256(roundBefore) + 1);
    }

    function test_invalidGuardianSetsRevert() public {
        address[] memory none = new address[](0);

        vm.startPrank(owner);
        vm.expectRevert(abi.encodeWithSelector(GuardianModule.InvalidThreshold.selector, uint8(1)));
        vault.setGuardians(none, 1); // empty set must use threshold 0

        vm.expectRevert(abi.encodeWithSelector(GuardianModule.InvalidGuardianCount.selector, uint256(2)));
        vault.setGuardians(_arr(g1, g2), 2); // fewer than 3

        vm.expectRevert(abi.encodeWithSelector(GuardianModule.InvalidGuardianCount.selector, uint256(8)));
        vault.setGuardians(_many(8), 2); // more than 7

        vm.expectRevert(abi.encodeWithSelector(GuardianModule.InvalidThreshold.selector, uint8(1)));
        vault.setGuardians(_arr(g1, g2, g3), 1); // threshold below 2

        vm.expectRevert(abi.encodeWithSelector(GuardianModule.InvalidThreshold.selector, uint8(3)));
        vault.setGuardians(_arr(g1, g2, g3), 3); // count must be at least threshold + 1

        vm.expectRevert(abi.encodeWithSelector(GuardianModule.DuplicateGuardian.selector, g1));
        vault.setGuardians(_arr(g1, g2, g1), 2);

        vm.expectRevert(ZeroAddress.selector);
        vault.setGuardians(_arr(g1, g2, address(0)), 2);
        vm.stopPrank();
    }

    function test_failedUpdateKeepsTheOldSet() public {
        _setGuardians();
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(GuardianModule.DuplicateGuardian.selector, g1));
        vault.setGuardians(_arr(g1, g1, g2), 2);

        assertEq(vault.guardianCount(), 3);
        assertTrue(vault.isGuardian(g1));
        assertTrue(vault.isGuardian(g2));
        assertTrue(vault.isGuardian(g3));
        assertEq(uint256(vault.threshold()), 2);
    }

    // ------------------------------------------------------------------ A7: mutual exclusion, both directions

    function test_A7_guardianCannotBeBeneficiary() public {
        _setBeneficiaries();
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(GuardianModule.GuardianIsBeneficiary.selector, b1));
        vault.setGuardians(_arr(b1, g2, g3), 2);
    }

    function test_A7_beneficiaryCannotBeGuardian() public {
        _setGuardians();
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(InheritanceVault.BeneficiaryIsGuardian.selector, g1));
        vault.setBeneficiaries(_arr(g1, b2, b3), _shares(5000, 3000, 2000));
    }

    function test_A7_ownerCannotBeGuardianOrBeneficiary() public {
        vm.startPrank(owner);
        vm.expectRevert(abi.encodeWithSelector(GuardianModule.GuardianIsOwner.selector, owner));
        vault.setGuardians(_arr(owner, g2, g3), 2);

        vm.expectRevert(abi.encodeWithSelector(InheritanceVault.BeneficiaryIsOwner.selector, owner));
        vault.setBeneficiaries(_arr(owner, b2, b3), _shares(5000, 3000, 2000));
        vm.stopPrank();
    }

    // ------------------------------------------------------------------ approval rules

    function test_approveOnlyInGuardianReview() public {
        _configureAll();
        uint64 round = vault.reviewRound();
        vm.prank(g1);
        vm.expectRevert(abi.encodeWithSelector(WrongStage.selector, Stage.ACTIVE));
        vault.approve(round);

        _reachQuorum(); // now FINAL_CHALLENGE
        round = vault.reviewRound();
        vm.prank(g3);
        vm.expectRevert(abi.encodeWithSelector(WrongStage.selector, Stage.FINAL_CHALLENGE));
        vault.approve(round);
    }

    function test_nonGuardianCannotApprove() public {
        _configureAll();
        _warpToReview();
        uint64 round = vault.reviewRound();
        vm.prank(stranger);
        vm.expectRevert(GuardianModule.NotGuardian.selector);
        vault.approve(round);

        vm.prank(owner);
        vm.expectRevert(GuardianModule.NotGuardian.selector);
        vault.approve(round);
    }

    function test_duplicateApprovalReverts() public {
        _configureAll();
        _warpToReview();
        _approve(g1);

        uint64 round = vault.reviewRound();
        vm.prank(g1);
        vm.expectRevert(GuardianModule.AlreadyApproved.selector);
        vault.approve(round);
        assertEq(uint256(vault.approvalCount(round)), 1);
    }

    function test_quorumTimestampIsRecordedByTheCompletingVote() public {
        _configureAll();
        _warpToReview();
        _approve(g1);
        assertEq(uint256(vault.quorumReachedAt()), 0);
        _approve(g2);
        assertEq(uint256(vault.quorumReachedAt()), block.timestamp);
    }

    // ------------------------------------------------------------------ A8 / A21: stale votes

    function test_A8_wrongRoundIsRejected() public {
        _configureAll();
        _warpToReview();
        uint64 round = vault.reviewRound();
        vm.prank(g1);
        vm.expectRevert(abi.encodeWithSelector(GuardianModule.StaleRound.selector, round, uint256(round) + 1));
        vault.approve(uint256(round) + 1);
    }

    function test_A8_votesFromBeforeARecoveryNeverCount() public {
        _configureAll();
        _warpToReview();
        uint64 oldRound = vault.reviewRound();
        _approve(g1);
        assertEq(uint256(vault.approvalCount(oldRound)), 1);

        vm.prank(owner);
        vault.checkIn();
        uint64 newRound = vault.reviewRound();
        assertEq(uint256(newRound), uint256(oldRound) + 1);

        _warpToReview();
        // the old round number no longer works
        vm.prank(g2);
        vm.expectRevert(abi.encodeWithSelector(GuardianModule.StaleRound.selector, newRound, uint256(oldRound)));
        vault.approve(oldRound);

        // and g1 starts from zero in the new round
        assertEq(uint256(vault.approvalCount(newRound)), 0);
        assertFalse(vault.hasApproved(newRound, g1));
        _approve(g1);
        assertEq(uint256(vault.approvalCount(newRound)), 1);
        assertEq(uint256(vault.quorumReachedAt()), 0); // one fresh vote is below the threshold of two
    }

    function test_A21_changingGuardiansStartsANewRound() public {
        _setGuardians();
        uint64 before = vault.reviewRound();
        vm.prank(owner);
        vault.setGuardians(_arr(g1, g2, g3), 2);
        assertEq(uint256(vault.reviewRound()), uint256(before) + 1);
    }

    // ------------------------------------------------------------------ A4: guardians have no asset authority

    function test_A4_belowThresholdDoesNotReachQuorumOrFinalize() public {
        _configureAll();
        _warpToReview();
        _approve(g1);
        assertTrue(vault.stage() == Stage.GUARDIAN_REVIEW);
        assertEq(uint256(vault.quorumReachedAt()), 0);

        vm.warp(block.timestamp + 365 days);
        assertTrue(vault.stage() == Stage.GUARDIAN_REVIEW);
        vm.expectRevert(abi.encodeWithSelector(WrongStage.selector, Stage.GUARDIAN_REVIEW));
        vault.finalize();
    }

    function test_A4_guardiansCannotMoveFundsOrChangeConfiguration() public {
        _configureAll();
        _fund(5 ether, 100e18);

        vm.startPrank(g1);
        vm.expectRevert(InheritanceVault.NotOwner.selector);
        vault.withdrawETH(1 ether);
        vm.expectRevert(InheritanceVault.NotOwner.selector);
        vault.withdrawToken(address(tokenA), 1e18);
        vm.expectRevert(InheritanceVault.NotOwner.selector);
        vault.setBeneficiaries(_arr(g1, b2), _shares(5000, 5000));
        vm.expectRevert(InheritanceVault.NotOwner.selector);
        vault.setGuardians(_arr(g1, g2, g3), 2);
        vm.expectRevert(InheritanceVault.NotOwner.selector);
        vault.checkIn();
        vm.expectRevert(InheritanceVault.NotExecuted.selector);
        vault.claimETH();
        vm.stopPrank();

        assertEq(address(vault).balance, 5 ether);
        assertEq(tokenA.balanceOf(address(vault)), 100e18);
    }

    // ------------------------------------------------------------------ A5 / A6: collusion

    function test_A5_ownerCheckInDefeatsCollusionThatReachedQuorum() public {
        _configureAll();
        _fund(5 ether, 0);
        _reachQuorum(); // g1 and g2 colluded
        assertTrue(vault.stage() == Stage.FINAL_CHALLENGE);

        vm.prank(owner);
        vault.checkIn();
        assertTrue(vault.stage() == Stage.ACTIVE);

        vm.warp(block.timestamp + 365 days);
        vm.expectRevert(abi.encodeWithSelector(WrongStage.selector, Stage.GUARDIAN_REVIEW));
        vault.finalize();
        assertEq(address(vault).balance, 5 ether);
    }

    /// @dev Documents the accepted residual risk: if the owner stays silent, colluding guardians do complete the
    ///      process as designed. Funds still go only to the configured beneficiaries, never to the guardians.
    function test_A6_collusionWithSilentOwnerPaysOnlyConfiguredBeneficiaries() public {
        _configureAll();
        _fund(10 ether, 0);
        _toExecuted();

        assertEq(vault.entitlement(address(0), g1), 0);
        assertEq(vault.entitlement(address(0), g2), 0);

        vm.prank(g1);
        vm.expectRevert(InheritanceVault.NotBeneficiary.selector);
        vault.claimETH();

        vm.prank(b1);
        vault.claimETH();
        vm.prank(b2);
        vault.claimETH();
        vm.prank(b3);
        vault.claimETH();

        assertEq(b1.balance, 5 ether);
        assertEq(b2.balance, 3 ether);
        assertEq(b3.balance, 2 ether);
        assertEq(g1.balance, 0);
        assertEq(g2.balance, 0);
        assertEq(g3.balance, 0);
    }
}
