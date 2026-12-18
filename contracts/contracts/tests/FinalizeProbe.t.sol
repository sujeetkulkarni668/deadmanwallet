// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {console2} from "forge-std/Test.sol";

import {VaultFixture} from "./VaultFixture.t.sol";
import {ProbeFailure, SnapshotPreview, TokenInfo, TokenStatus, Stage} from "../VaultTypes.sol";
import {InheritanceVault} from "../InheritanceVault.sol";
import {ProductionVaultFactory} from "../ProductionVaultFactory.sol";
import {TokenProbeLib} from "../TokenProbeLib.sol";
import {ProbeToken} from "../test-support/ProbeToken.sol";

/// @notice Vault-level behaviour of the snapshot probe: FAILED tokens are isolated and permanent, previews match,
///         and insufficient caller gas never marks a valid token FAILED. Covers A49 to A53. Not executed yet.
/// @dev The gas-limit SWEEP (A48) and the 8-hostile-token gas bound (A52) are measured here once and swept in the
///      TypeScript suite. Every number printed by this file is a measurement on your machine, not a calibration.
contract FinalizeProbeTest is VaultFixture {
    function _probeVault(uint256 count) internal returns (ProbeToken[] memory probes) {
        probes = new ProbeToken[](count);
        address[] memory list = new address[](count);
        for (uint256 i = 0; i < count; ++i) {
            probes[i] = new ProbeToken();
            list[i] = address(probes[i]);
        }
        ProductionVaultFactory f = new ProductionVaultFactory(list);
        vm.prank(owner);
        vault = InheritanceVault(payable(f.createVault(_prodTimings())));
        _setBeneficiaries();
        _setGuardians();
        vm.startPrank(owner);
        for (uint256 i = 0; i < count; ++i) {
            vault.addToken(list[i]);
        }
        vm.stopPrank();
    }

    function test_A49_aFailedTokenStaysFailedEvenIfItRecovers() public {
        ProbeToken[] memory probes = _probeVault(1);
        _fund(10 ether, 0);
        probes[0].setMode(ProbeToken.Mode.REVERT);
        _toExecuted();

        TokenInfo memory info = vault.tokenInfo(address(probes[0]));
        assertTrue(info.status == TokenStatus.FAILED);
        assertEq(info.snapshot, 0);

        // the token "heals" after finalization: nothing changes
        probes[0].setMode(ProbeToken.Mode.HONEST);
        probes[0].setBalance(999e18);
        info = vault.tokenInfo(address(probes[0]));
        assertTrue(info.status == TokenStatus.FAILED);
        assertEq(vault.entitlement(address(probes[0]), b1), 0);

        vm.prank(b1);
        vm.expectRevert(abi.encodeWithSelector(InheritanceVault.TokenFailed.selector, address(probes[0])));
        vault.claimToken(address(probes[0]));
    }

    function test_A52_oneFailedTokenDoesNotAffectEthOrOtherTokens() public {
        // fixture factory lists tokenA, tokenB and probeToken
        _configureAll();
        vm.prank(owner);
        vault.addToken(address(probeToken)); // honest at add time
        _fund(10 ether, 1000e18);
        probeToken.setMode(ProbeToken.Mode.LOOP); // burns its whole gas cap at finalize
        _toExecuted();

        assertTrue(vault.tokenInfo(address(probeToken)).status == TokenStatus.FAILED);
        assertTrue(vault.tokenInfo(address(tokenA)).status == TokenStatus.SNAPSHOTTED);

        vm.prank(b1);
        vault.claimETH();
        vm.prank(b1);
        vault.claimToken(address(tokenA));
        assertEq(b1.balance, 5 ether);
        assertEq(tokenA.balanceOf(b1), 500e18);
    }

    function test_A50_aHealthyTokensSnapshotIgnoresLaterBalanceChanges() public {
        ProbeToken[] memory probes = _probeVault(1);
        probes[0].setBalance(123);
        _toExecuted();
        assertEq(vault.tokenInfo(address(probes[0])).snapshot, 123);

        probes[0].setBalance(999_999);
        assertEq(vault.tokenInfo(address(probes[0])).snapshot, 123);
        assertEq(vault.entitlement(address(probes[0]), b1), 61); // floor(123 * 5000 / 10000)
    }

    function test_A51_previewMatchesWhatFinalizeRecords() public {
        ProbeToken[] memory probes = _probeVault(4);
        probes[0].setBalance(11);
        probes[1].setMode(ProbeToken.Mode.REVERT);
        probes[2].setMode(ProbeToken.Mode.LONG_33);
        probes[3].setMode(ProbeToken.Mode.MAX);
        _fund(1 ether, 0);
        _toClaimable();

        (uint256 ethBalance, SnapshotPreview[] memory items) = vault.previewSnapshot();
        assertEq(ethBalance, 1 ether);
        assertEq(items.length, 4);

        _finalize();
        for (uint256 i = 0; i < items.length; ++i) {
            TokenInfo memory info = vault.tokenInfo(items[i].token);
            if (items[i].ok) {
                assertTrue(info.status == TokenStatus.SNAPSHOTTED);
                assertEq(info.snapshot, items[i].balance);
            } else {
                assertTrue(info.status == TokenStatus.FAILED);
            }
        }
        assertEq(vault.tokenInfo(address(probes[3])).snapshot, type(uint256).max); // no uint128 limit
    }

    function test_maxUint256BalanceNeverOverflowsOrAffectsOtherAssets() public {
        ProbeToken[] memory probes = _probeVault(1);
        probes[0].setMode(ProbeToken.Mode.MAX);
        _fund(10 ether, 0);
        _toExecuted();

        assertEq(vault.entitlement(address(probes[0]), b1), type(uint256).max / 2); // floor(max * 5000 / 10000)
        vm.prank(b1);
        vm.expectRevert(); // the token has no real balance to pay from; only this token's claim is affected
        vault.claimToken(address(probes[0]));
        assertFalse(vault.hasClaimed(address(probes[0]), b1));

        vm.prank(b1);
        vault.claimETH();
        assertEq(b1.balance, 5 ether);
    }

    // ------------------------------------------------------------------ insufficient caller gas

    /// @dev Whatever happens with a deliberately small gas limit, no valid token may end up FAILED: either the whole
    ///      transaction reverts (nothing recorded) or it succeeds with every honest token SNAPSHOTTED.
    function test_A48_lowGasNeverProducesFailedTokensForHonestOnes() public {
        _configureAll();
        _fund(10 ether, 1000e18);
        _toClaimable();

        bool succeeded;
        try vault.finalize{gas: 150_000}() {
            succeeded = true;
        } catch {
            succeeded = false;
        }

        if (!succeeded) {
            assertFalse(vault.executed());
            assertTrue(vault.tokenInfo(address(tokenA)).status == TokenStatus.NONE);
            assertTrue(vault.tokenInfo(address(tokenB)).status == TokenStatus.NONE);
            _finalize(); // full gas
        }
        assertTrue(vault.executed());
        assertTrue(vault.tokenInfo(address(tokenA)).status == TokenStatus.SNAPSHOTTED);
        assertTrue(vault.tokenInfo(address(tokenB)).status == TokenStatus.SNAPSHOTTED);
    }

    // ------------------------------------------------------------------ measurements (not a calibration)

    function test_A52_measureFinalizeGasWithEightHostileTokens() public {
        ProbeToken[] memory probes = _probeVault(8);
        _fund(1 ether, 0);
        for (uint256 i = 0; i < 8; ++i) {
            probes[i].setMode(ProbeToken.Mode.LOOP); // every probe burns its full cap
        }
        _toClaimable();

        uint256 start = gasleft();
        vm.prank(stranger);
        vault.finalize();
        uint256 used = start - gasleft();

        console2.log("MEASURED finalize gas, 8 tokens that each burn the whole cap:", used);
        console2.log("PROVISIONAL BALANCE_GAS_CAP:", TokenProbeLib.BALANCE_GAS_CAP);
        assertTrue(vault.executed());
        for (uint256 i = 0; i < 8; ++i) {
            assertTrue(vault.tokenInfo(address(probes[i])).status == TokenStatus.FAILED);
        }
        // sanity bound only: eight full caps plus bookkeeping must stay far below a 30M block
        assertLt(used, 3_000_000);
    }

    function test_measureFinalizeGasWithEightHonestTokens() public {
        ProbeToken[] memory probes = _probeVault(8);
        for (uint256 i = 0; i < 8; ++i) {
            probes[i].setBalance(1000 + i);
        }
        _fund(1 ether, 0);
        _toClaimable();

        uint256 start = gasleft();
        vm.prank(stranger);
        vault.finalize();
        uint256 used = start - gasleft();
        console2.log("MEASURED finalize gas, 8 honest mock tokens:", used);
        assertTrue(vault.tokenInfo(address(probes[7])).status == TokenStatus.SNAPSHOTTED);
    }
}
