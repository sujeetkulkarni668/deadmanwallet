// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {VaultFixture} from "./VaultFixture.t.sol";
import {Stage, SecurityProfile, Timings, WrongStage} from "../VaultTypes.sol";
import {InheritanceVault} from "../InheritanceVault.sol";
import {GuardianModule} from "../GuardianModule.sol";
import {TimingLib} from "../TimingLib.sol";

/// @notice Lifecycle, recovery and configuration-lock tests. Covers A20, A28, A29 and the stage rules of
///         SECURITY section 4. Not executed yet.
contract LifecycleTest is VaultFixture {
    event StageAdvanced(Stage from, Stage to, uint64 at);

    function test_newVaultIsActiveAndOwnedByCreator() public {
        assertEq(vault.owner(), owner);
        assertTrue(vault.securityProfile() == SecurityProfile.PRODUCTION);
        assertTrue(vault.stage() == Stage.ACTIVE);
        assertFalse(vault.executed());
        assertEq(vault.factory(), address(factory));
    }

    function test_stageProgressionAndBoundaries() public {
        _configureAll();
        uint256 start = vault.lastCheckIn();
        uint256 deadline = start + INTERVAL;

        assertTrue(vault.stage() == Stage.ACTIVE);

        vm.warp(deadline - WARNING - 1);
        assertTrue(vault.stage() == Stage.ACTIVE);
        vm.warp(deadline - WARNING);
        assertTrue(vault.stage() == Stage.WARNING);
        vm.warp(deadline - 1);
        assertTrue(vault.stage() == Stage.WARNING);

        vm.warp(deadline);
        assertTrue(vault.stage() == Stage.GRACE_PERIOD);
        vm.warp(deadline + GRACE - 1);
        assertTrue(vault.stage() == Stage.GRACE_PERIOD);

        vm.warp(deadline + GRACE);
        assertTrue(vault.stage() == Stage.GUARDIAN_REVIEW);

        _approve(g1);
        assertTrue(vault.stage() == Stage.GUARDIAN_REVIEW);
        _approve(g2); // quorum reached
        assertTrue(vault.stage() == Stage.FINAL_CHALLENGE);

        uint256 quorumAt = vault.quorumReachedAt();
        vm.warp(quorumAt + CHALLENGE - 1);
        assertTrue(vault.stage() == Stage.FINAL_CHALLENGE);
        vm.warp(quorumAt + CHALLENGE);
        assertTrue(vault.stage() == Stage.CLAIMABLE);

        _finalize();
        assertTrue(vault.stage() == Stage.EXECUTED);
        assertTrue(vault.executed());
    }

    function test_checkInResetsDeadlineQuorumAndRound() public {
        _configureAll();
        _reachQuorum();
        assertTrue(vault.stage() == Stage.FINAL_CHALLENGE);
        uint64 roundBefore = vault.reviewRound();

        vm.prank(owner);
        vault.checkIn();

        assertTrue(vault.stage() == Stage.ACTIVE);
        assertEq(uint256(vault.quorumReachedAt()), 0);
        assertEq(uint256(vault.reviewRound()), uint256(roundBefore) + 1);
        assertEq(uint256(vault.lastCheckIn()), block.timestamp);
    }

    function test_checkInWorksInEveryStageExceptExecuted() public {
        _configureAll();

        // WARNING
        vm.warp(uint256(vault.lastCheckIn()) + INTERVAL - WARNING);
        assertTrue(vault.stage() == Stage.WARNING);
        _ownerCheckIn();

        // GRACE_PERIOD
        vm.warp(uint256(vault.lastCheckIn()) + INTERVAL);
        assertTrue(vault.stage() == Stage.GRACE_PERIOD);
        _ownerCheckIn();

        // GUARDIAN_REVIEW
        _warpToReview();
        assertTrue(vault.stage() == Stage.GUARDIAN_REVIEW);
        _ownerCheckIn();

        // FINAL_CHALLENGE
        _reachQuorum();
        assertTrue(vault.stage() == Stage.FINAL_CHALLENGE);
        _ownerCheckIn();

        // CLAIMABLE
        _toClaimable();
        assertTrue(vault.stage() == Stage.CLAIMABLE);
        _ownerCheckIn();
    }

    function _ownerCheckIn() internal {
        vm.prank(owner);
        vault.checkIn();
        assertTrue(vault.stage() == Stage.ACTIVE);
        assertEq(uint256(vault.quorumReachedAt()), 0);
    }

    function test_checkInRevertsAfterExecution() public {
        _configureAll();
        _toExecuted();
        vm.prank(owner);
        vm.expectRevert(InheritanceVault.AlreadyExecuted.selector);
        vault.checkIn();
    }

    function test_onlyOwnerCanCheckInOrCancel() public {
        vm.prank(stranger);
        vm.expectRevert(InheritanceVault.NotOwner.selector);
        vault.checkIn();

        _configureAll();
        _reachQuorum();
        vm.prank(g1);
        vm.expectRevert(InheritanceVault.NotOwner.selector);
        vault.cancelInheritance();
    }

    function test_cancelInheritanceOnlyFromReviewOnward() public {
        _configureAll();
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(WrongStage.selector, Stage.ACTIVE));
        vault.cancelInheritance();

        _warpToReview();
        vm.prank(owner);
        vault.cancelInheritance();
        assertTrue(vault.stage() == Stage.ACTIVE);
    }

    function test_cancelInheritanceFromChallengeAndClaimable() public {
        _configureAll();
        _reachQuorum();
        vm.prank(owner);
        vault.cancelInheritance();
        assertTrue(vault.stage() == Stage.ACTIVE);

        _toClaimable();
        vm.prank(owner);
        vault.cancelInheritance();
        assertTrue(vault.stage() == Stage.ACTIVE);
        assertEq(uint256(vault.quorumReachedAt()), 0);
    }

    function test_cancelInheritanceRevertsAfterExecution() public {
        _configureAll();
        _toExecuted();
        vm.prank(owner);
        vm.expectRevert(InheritanceVault.AlreadyExecuted.selector);
        vault.cancelInheritance();
    }

    // ------------------------------------------------------------------ A20: configuration locked outside ACTIVE/WARNING

    function test_A20_configurationLockedInGracePeriod() public {
        _configureAll();
        vm.warp(uint256(vault.lastCheckIn()) + INTERVAL); // GRACE_PERIOD
        bytes memory wrong = abi.encodeWithSelector(WrongStage.selector, Stage.GRACE_PERIOD);

        vm.startPrank(owner);
        vm.expectRevert(wrong);
        vault.setBeneficiaries(_arr(b1, b2), _shares(5000, 5000));
        vm.expectRevert(wrong);
        vault.setGuardians(_arr(g1, g2, g3), 2);
        vm.expectRevert(wrong);
        vault.addToken(address(probeToken));
        vm.expectRevert(wrong);
        vault.removeToken(address(tokenA));
        vm.expectRevert(wrong);
        vault.setTimings(_prodTimings());
        vm.stopPrank();
    }

    function test_A20_configurationLockedInEveryLaterStageAndAfterExecution() public {
        _configureAll();
        _warpToReview();
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(WrongStage.selector, Stage.GUARDIAN_REVIEW));
        vault.setBeneficiaries(_arr(b1, b2), _shares(5000, 5000));

        _approve(g1);
        _approve(g2);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(WrongStage.selector, Stage.FINAL_CHALLENGE));
        vault.setGuardians(_arr(g1, g2, g3), 2);

        vm.warp(uint256(vault.quorumReachedAt()) + CHALLENGE);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(WrongStage.selector, Stage.CLAIMABLE));
        vault.addToken(address(probeToken));

        _finalize();
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(WrongStage.selector, Stage.EXECUTED));
        vault.setTimings(_prodTimings());
    }

    function test_configurationOnlyByOwner() public {
        vm.startPrank(stranger);
        vm.expectRevert(InheritanceVault.NotOwner.selector);
        vault.setBeneficiaries(_arr(b1, b2), _shares(5000, 5000));
        vm.expectRevert(InheritanceVault.NotOwner.selector);
        vault.setGuardians(_arr(g1, g2, g3), 2);
        vm.expectRevert(InheritanceVault.NotOwner.selector);
        vault.addToken(address(tokenA));
        vm.expectRevert(InheritanceVault.NotOwner.selector);
        vault.setTimings(_prodTimings());
        vm.stopPrank();
    }

    // ------------------------------------------------------------------ A28: setTimings

    function test_A28_setTimingsResetsCheckInAndAppliesNewSet() public {
        uint256 later = block.timestamp + 20 days; // inside WARNING for the old interval
        vm.warp(later);
        assertTrue(vault.stage() == Stage.ACTIVE || vault.stage() == Stage.WARNING);

        Timings memory t = Timings({checkInInterval: 60 days, warningWindow: 5 days, gracePeriod: 20 days, challengePeriod: 10 days});
        vm.prank(owner);
        vault.setTimings(t);

        assertEq(uint256(vault.lastCheckIn()), later);
        assertEq(vault.deadline(), later + 60 days);
        Timings memory stored = vault.timings();
        assertEq(uint256(stored.checkInInterval), 60 days);
        assertEq(uint256(stored.challengePeriod), 10 days);
        assertTrue(vault.stage() == Stage.ACTIVE);
    }

    function test_A28_setTimingsValidatesTheWholeSetAtomically() public {
        // each field is individually plausible, but warning is not below the interval
        Timings memory bad = Timings({checkInInterval: 40 days, warningWindow: 40 days, gracePeriod: 20 days, challengePeriod: 10 days});
        vm.prank(owner);
        vm.expectRevert(TimingLib.WarningNotBelowInterval.selector);
        vault.setTimings(bad);

        // the stored set is unchanged after the failed update
        Timings memory stored = vault.timings();
        assertEq(uint256(stored.checkInInterval), uint256(INTERVAL));
    }

    function test_A28_setTimingsCannotAdvanceTheStage() public {
        vm.warp(uint256(vault.lastCheckIn()) + INTERVAL - 1); // WARNING, one second before the deadline
        Timings memory shorter = Timings({checkInInterval: 30 days, warningWindow: 3 days, gracePeriod: 14 days, challengePeriod: 7 days});
        vm.prank(owner);
        vault.setTimings(shorter);
        assertTrue(vault.stage() == Stage.ACTIVE);
    }

    // ------------------------------------------------------------------ A29: profile floors

    function test_A29_productionVaultRejectsDemoLevelTimings() public {
        Timings memory demo = Timings({checkInInterval: 5 minutes, warningWindow: 1 minutes, gracePeriod: 2 minutes, challengePeriod: 2 minutes});
        vm.prank(owner);
        vm.expectRevert(TimingLib.IntervalBelowFloor.selector);
        vault.setTimings(demo);

        vm.prank(owner);
        vm.expectRevert(TimingLib.IntervalBelowFloor.selector);
        factory.createVault(demo);
    }

    // ------------------------------------------------------------------ advance()

    function test_advanceEmitsOnlyWhenTheRecordedStageChanges() public {
        // no change yet: no event, still ACTIVE
        vm.recordLogs();
        vault.advance();
        assertEq(vm.getRecordedLogs().length, 0);

        vm.warp(uint256(vault.lastCheckIn()) + INTERVAL - WARNING);
        vm.expectEmit(false, false, false, true, address(vault));
        emit StageAdvanced(Stage.ACTIVE, Stage.WARNING, uint64(block.timestamp));
        vault.advance();
        assertTrue(vault.recordedStage() == Stage.WARNING);

        // second call: nothing changed, nothing logged
        vm.recordLogs();
        vault.advance();
        assertEq(vm.getRecordedLogs().length, 0);
    }

    function test_stageIsCorrectEvenIfAdvanceIsNeverCalled() public {
        _configureAll();
        _warpToReview();
        assertTrue(vault.stage() == Stage.GUARDIAN_REVIEW);
        assertTrue(vault.recordedStage() == Stage.ACTIVE); // never recorded, yet stage() is right
        _approve(g1); // the approve() path records it
        assertTrue(vault.recordedStage() == Stage.GUARDIAN_REVIEW);
    }

    // ------------------------------------------------------------------ finalize preconditions

    function test_finalizeRevertsBeforeClaimable() public {
        _configureAll();
        vm.expectRevert(abi.encodeWithSelector(WrongStage.selector, Stage.ACTIVE));
        vault.finalize();

        _reachQuorum();
        vm.expectRevert(abi.encodeWithSelector(WrongStage.selector, Stage.FINAL_CHALLENGE));
        vault.finalize();
    }

    function test_finalizeRevertsWithoutBeneficiaries() public {
        _setGuardians();
        _toClaimable();
        vm.expectRevert(InheritanceVault.NoBeneficiaries.selector);
        vault.finalize();
    }

    function test_finalizeTwiceReverts() public {
        _configureAll();
        _toExecuted();
        vm.expectRevert(abi.encodeWithSelector(WrongStage.selector, Stage.EXECUTED));
        vault.finalize();
    }

    function test_vaultWithoutGuardiansCanNeverReachClaimable() public {
        _setBeneficiaries(); // no guardians configured
        _warpToReview();
        assertTrue(vault.stage() == Stage.GUARDIAN_REVIEW);
        uint64 round = vault.reviewRound();
        vm.prank(g1);
        vm.expectRevert(GuardianModule.NotGuardian.selector);
        vault.approve(round);

        vm.warp(block.timestamp + 3650 days);
        assertTrue(vault.stage() == Stage.GUARDIAN_REVIEW);
        vm.expectRevert(abi.encodeWithSelector(WrongStage.selector, Stage.GUARDIAN_REVIEW));
        vault.finalize();
    }
}
