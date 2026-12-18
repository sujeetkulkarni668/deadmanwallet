// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Test, console2} from "forge-std/Test.sol";
import {ProbeFailure} from "../VaultTypes.sol";
import {TokenProbeLib} from "../TokenProbeLib.sol";
import {ProbeToken} from "../test-support/ProbeToken.sol";
import {TokenProbeHarness} from "../test-support/TokenProbeHarness.sol";

/// @notice Library-level tests for TokenProbeLib. They cover the library portions of test IDs A43 to A47
///         and the first part of the calibration work behind A48 and A52. The vault-level versions
///         (probe results driving `finalize()`, the gas-limit sweep, permanence of FAILED) come with
///         InheritanceVault.
/// @dev The two `console2.log` measurements are the first calibration data for the PROVISIONAL gas
///      constants. They are measurements on the developer's machine, not a calibration by themselves.
contract ProbeTest is Test {
    ProbeToken internal token;
    TokenProbeHarness internal h;
    address internal constant ACCOUNT = address(0xA11CE);

    function setUp() public {
        token = new ProbeToken();
        h = new TokenProbeHarness();
        token.setBalance(123);
    }

    function _expectFailure(ProbeToken.Mode m, ProbeFailure want) internal {
        token.setMode(m);
        (bool ok, uint256 bal, ProbeFailure why) = h.probe(address(token), ACCOUNT);
        assertFalse(ok);
        assertEq(bal, 0);
        assertTrue(why == want);
    }

    // ------------------------------------------------------------------ accepted responses

    function test_honestTokenReturnsBalance() public {
        (bool ok, uint256 bal, ProbeFailure why) = h.probe(address(token), ACCOUNT);
        assertTrue(ok);
        assertEq(bal, 123);
        assertTrue(why == ProbeFailure.NONE);
    }

    function test_A46_zeroBalanceIsAValidSnapshot() public {
        token.setBalance(0);
        (bool ok, uint256 bal, ProbeFailure why) = h.probe(address(token), ACCOUNT);
        assertTrue(ok);
        assertEq(bal, 0);
        assertTrue(why == ProbeFailure.NONE);
    }

    function test_A46_midRangeBalanceIsAccepted() public {
        token.setBalance(2 ** 200 + 7);
        (bool ok, uint256 bal,) = h.probe(address(token), ACCOUNT);
        assertTrue(ok);
        assertEq(bal, 2 ** 200 + 7);
    }

    /// @dev No uint128 limit: the maximum uint256 is accepted as a valid 32-byte word.
    function test_A46_maxUint256IsAccepted() public {
        token.setMode(ProbeToken.Mode.MAX);
        (bool ok, uint256 bal, ProbeFailure why) = h.probe(address(token), ACCOUNT);
        assertTrue(ok);
        assertEq(bal, type(uint256).max);
        assertTrue(why == ProbeFailure.NONE);
    }

    // ------------------------------------------------------------------ A47: no code

    function test_A47_addressWithoutCodeIsNoCode() public {
        (bool ok, uint256 bal, ProbeFailure why) = h.probe(address(0xBEEF), ACCOUNT);
        assertFalse(ok);
        assertEq(bal, 0);
        assertTrue(why == ProbeFailure.NO_CODE);
    }

    function test_A47_externallyOwnedAccountIsNoCode() public {
        (bool ok,, ProbeFailure why) = h.probe(ACCOUNT, ACCOUNT);
        assertFalse(ok);
        assertTrue(why == ProbeFailure.NO_CODE);
    }

    // ------------------------------------------------------------------ A44: reverts

    function test_A44_revertIsCallFailed() public {
        _expectFailure(ProbeToken.Mode.REVERT, ProbeFailure.CALL_FAILED);
    }

    function test_A44_revertWithHugeDataIsCallFailed() public {
        _expectFailure(ProbeToken.Mode.REVERT_BOMB, ProbeFailure.CALL_FAILED);
    }

    // ------------------------------------------------------------------ A43: strict 32-byte return validation

    function test_A43_emptyReturnIsBadSize() public {
        _expectFailure(ProbeToken.Mode.EMPTY, ProbeFailure.BAD_SIZE);
    }

    function test_A43_31ByteReturnIsBadSize() public {
        _expectFailure(ProbeToken.Mode.SHORT_31, ProbeFailure.BAD_SIZE);
    }

    function test_A43_33ByteReturnIsBadSize() public {
        _expectFailure(ProbeToken.Mode.LONG_33, ProbeFailure.BAD_SIZE);
    }

    function test_A43_64ByteReturnIsBadSize() public {
        _expectFailure(ProbeToken.Mode.LONG_64, ProbeFailure.BAD_SIZE);
    }

    /// @dev A 50,000-byte return is rejected and is never copied: the caller's gas stays well below the cap.
    function test_A43_returnBombIsBadSizeAndCostsTheCallerLittle() public {
        token.setMode(ProbeToken.Mode.RETURN_BOMB);
        (uint256 gasUsed, bool ok,, ProbeFailure why) = h.measure(address(token), ACCOUNT);
        assertFalse(ok);
        assertTrue(why == ProbeFailure.BAD_SIZE);
        assertLt(gasUsed, TokenProbeLib.BALANCE_GAS_CAP);
    }

    // ------------------------------------------------------------------ A45: gas burner fails closed

    function test_A45_infiniteLoopBurnsTheFullCapThenFailsClosed() public {
        token.setMode(ProbeToken.Mode.LOOP);
        (uint256 gasUsed, bool ok,, ProbeFailure why) = h.measure(address(token), ACCOUNT);
        assertFalse(ok);
        assertTrue(why == ProbeFailure.CALL_FAILED);
        // The callee was given, and used, the whole cap. The caller kept the rest.
        assertGe(gasUsed, TokenProbeLib.BALANCE_GAS_CAP);
        assertLt(gasUsed, TokenProbeLib.BALANCE_GAS_CAP + 30_000);
    }

    // ------------------------------------------------------------------ insufficient caller gas must revert, never FAIL

    function test_insufficientCallerGasRevertsForAnHonestToken() public {
        vm.expectRevert(TokenProbeLib.InsufficientGas.selector);
        h.probe{gas: 50_000}(address(token), ACCOUNT);
    }

    function test_insufficientCallerGasRevertsForAHostileToken() public {
        token.setMode(ProbeToken.Mode.LOOP);
        vm.expectRevert(TokenProbeLib.InsufficientGas.selector);
        h.probe{gas: 50_000}(address(token), ACCOUNT);
    }

    function test_enoughCallerGasLetsAnHonestTokenSucceed() public {
        (bool ok, uint256 bal,) = h.probe{gas: 400_000}(address(token), ACCOUNT);
        assertTrue(ok);
        assertEq(bal, 123);
    }

    // ------------------------------------------------------------------ calibration measurements (provisional constants)

    /// @dev Records the gas an honest token needs and how far below the provisional cap it sits.
    ///      Copy the logged numbers back to the project before any constant is declared final.
    function test_measurement_honestMockToken() public {
        (uint256 gasUsed, bool ok,,) = h.measure(address(token), ACCOUNT);
        assertTrue(ok);
        console2.log("MEASURED probe gas, honest mock token:", gasUsed);
        console2.log("PROVISIONAL BALANCE_GAS_CAP:", TokenProbeLib.BALANCE_GAS_CAP);
        console2.log("PROVISIONAL PROBE_GAS_MARGIN:", TokenProbeLib.PROBE_GAS_MARGIN);
        console2.log("requiredGas():", TokenProbeLib.requiredGas());
        assertLt(gasUsed, TokenProbeLib.BALANCE_GAS_CAP / 2, "honest probe should use far less than the cap");
    }
}
