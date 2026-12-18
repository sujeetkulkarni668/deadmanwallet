// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {Stage, Timings, Bounds} from "../VaultTypes.sol";
import {TimingLib} from "../TimingLib.sol";
import {TimingLibHarness} from "../test-support/TimingLibHarness.sol";

/// @notice Library-level tests for TimingLib. They cover the library portions of test IDs A24, A25, A26,
///         A27, A30 and A31. The vault-level parts (A28 `setTimings`, A29 profile enforcement, vault
///         creation) are added when InheritanceVault and the factories exist.
/// @dev Assertions cast to uint256 on purpose: forge-std has uint256 and int256 overloads and a smaller
///      unsigned type would make the overload ambiguous.
contract TimingTest is Test {
    TimingLibHarness internal h;
    Bounds internal prod;
    Bounds internal demo;

    function setUp() public {
        h = new TimingLibHarness();
        prod = Bounds({minInterval: 30 days, minWarning: 3 days, minGrace: 14 days, minChallenge: 7 days});
        demo = Bounds({minInterval: 5 minutes, minWarning: 1 minutes, minGrace: 2 minutes, minChallenge: 2 minutes});
    }

    // ------------------------------------------------------------------ helpers

    function _t(uint64 i, uint64 w, uint64 g, uint64 c) internal pure returns (Timings memory) {
        return Timings({checkInInterval: i, warningWindow: w, gracePeriod: g, challengePeriod: c});
    }

    function _atFloors(Bounds memory b) internal pure returns (Timings memory) {
        return _t(b.minInterval, b.minWarning, b.minGrace, b.minChallenge);
    }

    function _assertStage(Stage got, Stage want, string memory what) internal {
        assertTrue(got == want, what);
    }

    // ------------------------------------------------------------------ A24: relationships

    function test_A24_zeroIntervalReverts() public {
        vm.expectRevert(TimingLib.IntervalZero.selector);
        h.validate(_t(0, 0, 14 days, 7 days), prod);
    }

    function test_A24_zeroWarningReverts() public {
        vm.expectRevert(TimingLib.WarningWindowZero.selector);
        h.validate(_t(30 days, 0, 14 days, 7 days), prod);
    }

    function test_A24_zeroGraceReverts() public {
        vm.expectRevert(TimingLib.GracePeriodZero.selector);
        h.validate(_t(30 days, 3 days, 0, 7 days), prod);
    }

    function test_A24_zeroChallengeReverts() public {
        vm.expectRevert(TimingLib.ChallengePeriodZero.selector);
        h.validate(_t(30 days, 3 days, 14 days, 0), prod);
    }

    function test_A24_warningEqualToIntervalReverts() public {
        vm.expectRevert(TimingLib.WarningNotBelowInterval.selector);
        h.validate(_t(30 days, 30 days, 14 days, 7 days), prod);
    }

    function test_A24_warningAboveIntervalReverts() public {
        vm.expectRevert(TimingLib.WarningNotBelowInterval.selector);
        h.validate(_t(30 days, 31 days, 14 days, 7 days), prod);
    }

    function test_A24_warningOneSecondBelowIntervalIsAccepted() public view {
        h.validate(_t(30 days, 30 days - 1, 14 days, 7 days), prod);
    }

    // ------------------------------------------------------------------ A25: floors and maxima, both profiles

    function test_A25_productionFloors() public {
        _checkFloors(prod);
    }

    function test_A25_demoFloors() public {
        _checkFloors(demo);
    }

    function _checkFloors(Bounds memory b) internal {
        // Exactly at the floors: accepted.
        h.validate(_atFloors(b), b);

        // One second below each floor: rejected with the matching error.
        Timings memory t = _atFloors(b);
        t.checkInInterval = b.minInterval - 1;
        vm.expectRevert(TimingLib.IntervalBelowFloor.selector);
        h.validate(t, b);

        t = _atFloors(b);
        t.warningWindow = b.minWarning - 1;
        vm.expectRevert(TimingLib.WarningBelowFloor.selector);
        h.validate(t, b);

        t = _atFloors(b);
        t.gracePeriod = b.minGrace - 1;
        vm.expectRevert(TimingLib.GraceBelowFloor.selector);
        h.validate(t, b);

        t = _atFloors(b);
        t.challengePeriod = b.minChallenge - 1;
        vm.expectRevert(TimingLib.ChallengeBelowFloor.selector);
        h.validate(t, b);
    }

    function test_A25_maxima() public {
        uint64 max = TimingLib.MAX_DURATION;

        // Exactly at the maximum: accepted.
        h.validate(_t(max, 3 days, max, max), prod);

        // One second above: rejected.
        vm.expectRevert(TimingLib.IntervalAboveMax.selector);
        h.validate(_t(max + 1, 3 days, 14 days, 7 days), prod);

        vm.expectRevert(TimingLib.GraceAboveMax.selector);
        h.validate(_t(30 days, 3 days, max + 1, 7 days), prod);

        vm.expectRevert(TimingLib.ChallengeAboveMax.selector);
        h.validate(_t(30 days, 3 days, 14 days, max + 1), prod);
    }

    function test_A25_maximumIsTenYearsOfDays() public {
        assertEq(uint256(TimingLib.MAX_DURATION), uint256(3650 days));
    }

    // ------------------------------------------------------------------ A26: all durations at the maximum

    function test_A26_allMaximumDurationsDeriveEveryStageWithoutReverting() public {
        uint64 max = TimingLib.MAX_DURATION;
        Timings memory t = _t(max, max - 1, max, max);
        h.validate(t, prod);

        uint256 start = 1_000_000;
        uint256 deadline = start + max;

        _assertStage(TimingLib.stageAt(t, uint64(start), 0, false, start), Stage.ACTIVE, "start: ACTIVE");
        _assertStage(TimingLib.stageAt(t, uint64(start), 0, false, start + 1), Stage.WARNING, "warning start");
        _assertStage(TimingLib.stageAt(t, uint64(start), 0, false, deadline - 1), Stage.WARNING, "deadline - 1");
        _assertStage(TimingLib.stageAt(t, uint64(start), 0, false, deadline), Stage.GRACE_PERIOD, "deadline");
        _assertStage(
            TimingLib.stageAt(t, uint64(start), 0, false, deadline + max - 1), Stage.GRACE_PERIOD, "grace end - 1"
        );
        _assertStage(
            TimingLib.stageAt(t, uint64(start), 0, false, deadline + max), Stage.GUARDIAN_REVIEW, "grace end"
        );

        uint64 quorumAt = uint64(deadline + max + 5);
        _assertStage(
            TimingLib.stageAt(t, uint64(start), quorumAt, false, uint256(quorumAt) + max - 1),
            Stage.FINAL_CHALLENGE,
            "challenge end - 1"
        );
        _assertStage(
            TimingLib.stageAt(t, uint64(start), quorumAt, false, uint256(quorumAt) + max), Stage.CLAIMABLE, "challenge end"
        );
    }

    // ------------------------------------------------------------------ A27: boundaries at -1 / 0 / +1 second

    // Timeline used below: lastCheckIn = 10_000, interval 1000, warning 100, grace 200, challenge 300
    //   warning starts 10_900, deadline 11_000, grace ends 11_200.

    function test_A27_boundariesWithoutQuorum() public {
        Timings memory t = _t(1000, 100, 200, 300);
        uint64 last = 10_000;

        // warning start (deadline - warningWindow = 10_900)
        _assertStage(TimingLib.stageAt(t, last, 0, false, 10_899), Stage.ACTIVE, "ws-1");
        _assertStage(TimingLib.stageAt(t, last, 0, false, 10_900), Stage.WARNING, "ws");
        _assertStage(TimingLib.stageAt(t, last, 0, false, 10_901), Stage.WARNING, "ws+1");

        // deadline (11_000)
        _assertStage(TimingLib.stageAt(t, last, 0, false, 10_999), Stage.WARNING, "dl-1");
        _assertStage(TimingLib.stageAt(t, last, 0, false, 11_000), Stage.GRACE_PERIOD, "dl");
        _assertStage(TimingLib.stageAt(t, last, 0, false, 11_001), Stage.GRACE_PERIOD, "dl+1");

        // grace end (11_200)
        _assertStage(TimingLib.stageAt(t, last, 0, false, 11_199), Stage.GRACE_PERIOD, "ge-1");
        _assertStage(TimingLib.stageAt(t, last, 0, false, 11_200), Stage.GUARDIAN_REVIEW, "ge");
        _assertStage(TimingLib.stageAt(t, last, 0, false, 11_201), Stage.GUARDIAN_REVIEW, "ge+1");
    }

    function test_A27_boundariesWithQuorum() public {
        Timings memory t = _t(1000, 100, 200, 300);
        uint64 last = 10_000;
        uint64 quorumAt = 11_500; // challenge ends at 11_800

        _assertStage(TimingLib.stageAt(t, last, quorumAt, false, 11_500), Stage.FINAL_CHALLENGE, "q");
        _assertStage(TimingLib.stageAt(t, last, quorumAt, false, 11_799), Stage.FINAL_CHALLENGE, "ce-1");
        _assertStage(TimingLib.stageAt(t, last, quorumAt, false, 11_800), Stage.CLAIMABLE, "ce");
        _assertStage(TimingLib.stageAt(t, last, quorumAt, false, 11_801), Stage.CLAIMABLE, "ce+1");
    }

    function test_A27_executedAlwaysWins() public {
        Timings memory t = _t(1000, 100, 200, 300);
        _assertStage(TimingLib.stageAt(t, 10_000, 0, true, 10_000), Stage.EXECUTED, "executed at start");
        _assertStage(TimingLib.stageAt(t, 10_000, 11_500, true, 11_500), Stage.EXECUTED, "executed at quorum");
        _assertStage(TimingLib.stageAt(t, 10_000, 11_500, true, 99_999), Stage.EXECUTED, "executed later");
    }

    // ------------------------------------------------------------------ A30: fuzz

    /// @dev Builds a structurally valid shape (0 < warning < interval, grace > 0, challenge > 0) from raw fuzz inputs.
    ///      First arguments to `bound` are cast to uint256: forge-std also has an int256 overload, and a smaller
    ///      unsigned type would make the call ambiguous.
    function _shape(uint64 i, uint64 w, uint64 g, uint64 c) internal pure returns (Timings memory t) {
        t.checkInInterval = uint64(bound(uint256(i), 2, TimingLib.MAX_DURATION));
        t.warningWindow = uint64(bound(uint256(w), 1, uint256(t.checkInInterval) - 1));
        t.gracePeriod = uint64(bound(uint256(g), 1, TimingLib.MAX_DURATION));
        t.challengePeriod = uint64(bound(uint256(c), 1, TimingLib.MAX_DURATION));
    }

    /// @dev Builds a configuration that lies inside the given profile bounds.
    function _withinBounds(uint64 i, uint64 w, uint64 g, uint64 c, Bounds memory b)
        internal
        pure
        returns (Timings memory t)
    {
        t.checkInInterval = uint64(bound(uint256(i), b.minInterval, TimingLib.MAX_DURATION));
        t.warningWindow = uint64(bound(uint256(w), b.minWarning, uint256(t.checkInInterval) - 1));
        t.gracePeriod = uint64(bound(uint256(g), b.minGrace, TimingLib.MAX_DURATION));
        t.challengePeriod = uint64(bound(uint256(c), b.minChallenge, TimingLib.MAX_DURATION));
    }

    function _assertMonotone(Timings memory t, uint256 lastRaw, uint256 a, uint256 b) internal {
        uint256 start = bound(lastRaw, 0, 2 ** 40);
        uint256 horizon = start + 4 * uint256(TimingLib.MAX_DURATION) + 10;
        uint256 t1 = bound(a, start, horizon);
        uint256 t2 = bound(b, t1, horizon);

        uint256 s1 = uint256(uint8(TimingLib.stageAt(t, uint64(start), 0, false, t1)));
        uint256 s2 = uint256(uint8(TimingLib.stageAt(t, uint64(start), 0, false, t2)));
        assertLe(s1, s2);
    }

    /// @dev With no quorum and not executed, the stage never moves backwards as time advances.
    function testFuzz_A30_stageIsMonotoneInTime(uint64 i, uint64 w, uint64 g, uint64 c, uint256 last, uint256 a, uint256 b)
        public
    {
        _assertMonotone(_shape(i, w, g, c), last, a, b);
    }

    /// @dev Every configuration inside the profile bounds is accepted.
    function testFuzz_A30_validConfigsAreAccepted(uint64 i, uint64 w, uint64 g, uint64 c, bool useDemo) public {
        Bounds memory b = prod;
        if (useDemo) b = demo;
        h.validate(_withinBounds(i, w, g, c, b), b);
    }

    /// @dev Anything the validator accepts satisfies every documented invariant (SECURITY I7).
    function testFuzz_A30_acceptedConfigsSatisfyInvariants(uint64 i, uint64 w, uint64 g, uint64 c, bool useDemo) public {
        Bounds memory b = prod;
        if (useDemo) b = demo;
        Timings memory t = _t(i, w, g, c);

        try h.validate(t, b) {
            assertGt(uint256(t.warningWindow), 0);
            assertLt(uint256(t.warningWindow), uint256(t.checkInInterval));
            assertGt(uint256(t.gracePeriod), 0);
            assertGt(uint256(t.challengePeriod), 0);
            assertGe(uint256(t.checkInInterval), uint256(b.minInterval));
            assertGe(uint256(t.warningWindow), uint256(b.minWarning));
            assertGe(uint256(t.gracePeriod), uint256(b.minGrace));
            assertGe(uint256(t.challengePeriod), uint256(b.minChallenge));
            assertLe(uint256(t.checkInInterval), uint256(TimingLib.MAX_DURATION));
            assertLe(uint256(t.gracePeriod), uint256(TimingLib.MAX_DURATION));
            assertLe(uint256(t.challengePeriod), uint256(TimingLib.MAX_DURATION));
        } catch {
            // rejected configurations are fine; this test only checks what is accepted
        }
    }

    // ------------------------------------------------------------------ A31: extreme timestamps

    function test_A31_extremeTimestampsDoNotOverflow() public {
        uint64 max = TimingLib.MAX_DURATION;
        Timings memory t = _t(max, max - 1, max, max);
        uint64 big = type(uint64).max;

        // lastCheckIn and now both at the top of the uint64 range
        _assertStage(TimingLib.stageAt(t, big, 0, false, big), Stage.ACTIVE, "top of range, no quorum");
        // a quorum recorded at the top of the range
        _assertStage(TimingLib.stageAt(t, big, big, false, big), Stage.FINAL_CHALLENGE, "top of range, quorum");
        // far-future time with an early check-in
        _assertStage(TimingLib.stageAt(t, 1, 0, false, big), Stage.GUARDIAN_REVIEW, "far future");
        // timestamps near 2^40 (about year 36,000)
        uint64 near40 = uint64(2 ** 40);
        _assertStage(TimingLib.stageAt(t, near40, 0, false, uint256(near40) + max), Stage.GRACE_PERIOD, "2^40 deadline");
    }
}
