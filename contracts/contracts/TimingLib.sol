// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Stage, Timings, Bounds} from "./VaultTypes.sol";

/// @title TimingLib
/// @notice Single source of truth for timing validation and stage derivation.
/// @dev Invariants protected here (SECURITY I7):
///        0 < warningWindow < checkInInterval, gracePeriod > 0, challengePeriod > 0,
///        every duration within the profile floors and at most MAX_DURATION.
///      Safe arithmetic: every stored duration is a uint64 bounded by MAX_DURATION (3650 days) and every
///      timestamp is a realistic uint64, while all sums are computed in uint256. No sum can overflow, so
///      `stageAt` cannot revert from arithmetic. There is no `unchecked` block in this file, and no
///      timestamp subtraction: every boundary is compared additively.
library TimingLib {
    /// @notice Upper bound for every configurable duration.
    uint64 internal constant MAX_DURATION = 3650 days;

    error IntervalZero();
    error WarningWindowZero();
    error GracePeriodZero();
    error ChallengePeriodZero();
    error WarningNotBelowInterval();
    error IntervalBelowFloor();
    error WarningBelowFloor();
    error GraceBelowFloor();
    error ChallengeBelowFloor();
    error IntervalAboveMax();
    error GraceAboveMax();
    error ChallengeAboveMax();

    /// @notice Reverts unless `t` is a valid configuration under `b`. Checks run in a fixed, documented order.
    function validate(Timings memory t, Bounds memory b) internal pure {
        if (t.checkInInterval == 0) revert IntervalZero();
        if (t.warningWindow == 0) revert WarningWindowZero();
        if (t.gracePeriod == 0) revert GracePeriodZero();
        if (t.challengePeriod == 0) revert ChallengePeriodZero();
        if (t.warningWindow >= t.checkInInterval) revert WarningNotBelowInterval();

        if (t.checkInInterval < b.minInterval) revert IntervalBelowFloor();
        if (t.warningWindow < b.minWarning) revert WarningBelowFloor();
        if (t.gracePeriod < b.minGrace) revert GraceBelowFloor();
        if (t.challengePeriod < b.minChallenge) revert ChallengeBelowFloor();

        // warningWindow < checkInInterval, so warningWindow cannot exceed the maximum once the interval does not.
        if (t.checkInInterval > MAX_DURATION) revert IntervalAboveMax();
        if (t.gracePeriod > MAX_DURATION) revert GraceAboveMax();
        if (t.challengePeriod > MAX_DURATION) revert ChallengeAboveMax();
    }

    /// @notice Check-in deadline: lastCheckIn + checkInInterval.
    function deadlineOf(Timings memory t, uint64 lastCheckIn) internal pure returns (uint256) {
        return uint256(lastCheckIn) + t.checkInInterval;
    }

    /// @notice Derives the lifecycle stage. All comparisons are half-open and additive.
    /// @param t Vault timings.
    /// @param lastCheckIn Timestamp of the last owner check-in (or creation, or `setTimings`).
    /// @param quorumReachedAt 0 if guardian quorum has not been reached, otherwise the quorum timestamp.
    /// @param executed True once `finalize()` has run.
    /// @param nowTs Current timestamp. Must be a realistic timestamp (within uint64 range).
    function stageAt(
        Timings memory t,
        uint64 lastCheckIn,
        uint64 quorumReachedAt,
        bool executed,
        uint256 nowTs
    ) internal pure returns (Stage) {
        if (executed) return Stage.EXECUTED;

        if (quorumReachedAt != 0) {
            return nowTs >= uint256(quorumReachedAt) + t.challengePeriod ? Stage.CLAIMABLE : Stage.FINAL_CHALLENGE;
        }

        uint256 deadline = deadlineOf(t, lastCheckIn);
        if (nowTs + t.warningWindow < deadline) return Stage.ACTIVE;
        if (nowTs < deadline) return Stage.WARNING;
        if (nowTs < deadline + t.gracePeriod) return Stage.GRACE_PERIOD;
        return Stage.GUARDIAN_REVIEW;
    }
}
