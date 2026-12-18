// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {VaultFixture} from "./VaultFixture.t.sol";
import {ProbeFailure, TokenInfo, TokenStatus, Stage, WrongStage, ZeroAddress} from "../VaultTypes.sol";
import {InheritanceVault} from "../InheritanceVault.sol";
import {ProductionVaultFactory} from "../ProductionVaultFactory.sol";
import {MockERC20} from "../test-support/MockERC20.sol";
import {FeeOnTransferToken} from "../test-support/FeeOnTransferToken.sol";
import {RebasingToken} from "../test-support/RebasingToken.sol";
import {BadTransferToken} from "../test-support/BadTransferToken.sol";
import {ProbeToken} from "../test-support/ProbeToken.sol";

/// @notice ETH and ERC-20 deposits, withdrawals, snapshots and token isolation. Covers A1, A2, A3, A12, A15, A32 to
///         A36 and the deposit and withdrawal rules. Not executed yet.
contract TokenAccountingTest is VaultFixture {
    function _vaultWith(address[] memory tokens) internal returns (InheritanceVault v) {
        ProductionVaultFactory f = new ProductionVaultFactory(tokens);
        vm.prank(owner);
        v = InheritanceVault(payable(f.createVault(_prodTimings())));
    }

    function _list(address a) internal pure returns (address[] memory r) {
        r = new address[](1);
        r[0] = a;
    }

    // ------------------------------------------------------------------ ETH deposits

    function test_anyoneCanDepositEthAndZeroIsRejected() public {
        vm.deal(stranger, 10 ether);
        vm.prank(stranger);
        (bool ok,) = address(vault).call{value: 1 ether}("");
        assertTrue(ok);
        assertEq(address(vault).balance, 1 ether);

        vm.prank(stranger);
        (bool zeroOk,) = address(vault).call{value: 0}("");
        assertFalse(zeroOk);
    }

    // ------------------------------------------------------------------ token allowlist

    function test_depositRequiresAllowlistAndPositiveAmount() public {
        tokenA.mint(owner, 100e18);
        vm.startPrank(owner);
        tokenA.approve(address(vault), type(uint256).max);

        vm.expectRevert(abi.encodeWithSelector(InheritanceVault.TokenNotAllowlisted.selector, address(tokenA)));
        vault.depositToken(address(tokenA), 10e18);

        vault.addToken(address(tokenA));
        vm.expectRevert(InheritanceVault.ZeroAmount.selector);
        vault.depositToken(address(tokenA), 0);

        vault.depositToken(address(tokenA), 10e18);
        vm.stopPrank();
        assertEq(tokenA.balanceOf(address(vault)), 10e18);
    }

    function test_anyoneCanDepositAnAllowlistedToken() public {
        _addTokens();
        tokenA.mint(stranger, 50e18);
        vm.startPrank(stranger);
        tokenA.approve(address(vault), 50e18);
        vault.depositToken(address(tokenA), 50e18);
        vm.stopPrank();
        assertEq(tokenA.balanceOf(address(vault)), 50e18);
    }

    function test_A32_tokenOutsideTheFactoryListCannotBeAdded() public {
        MockERC20 other = new MockERC20("Other", "OTH");
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(InheritanceVault.TokenNotSupported.selector, address(other)));
        vault.addToken(address(other));
    }

    function test_addAndRemoveTokenRules() public {
        vm.startPrank(owner);
        vm.expectRevert(ZeroAddress.selector);
        vault.addToken(address(0));

        vault.addToken(address(tokenA));
        vm.expectRevert(abi.encodeWithSelector(InheritanceVault.TokenAlreadyAllowlisted.selector, address(tokenA)));
        vault.addToken(address(tokenA));

        vm.expectRevert(abi.encodeWithSelector(InheritanceVault.TokenNotAllowlisted.selector, address(tokenB)));
        vault.removeToken(address(tokenB));

        vault.addToken(address(tokenB));
        assertEq(vault.tokenList().length, 2);
        vault.removeToken(address(tokenA));
        assertEq(vault.tokenList().length, 1);
        assertEq(vault.tokenList()[0], address(tokenB));
        assertFalse(vault.tokenInfo(address(tokenA)).allowlisted);

        vault.addToken(address(tokenA)); // can be re-added
        assertEq(vault.tokenList().length, 2);
        vm.stopPrank();
    }

    function test_addTokenRunsTheProbe() public {
        probeToken.setMode(ProbeToken.Mode.REVERT);
        vm.prank(owner);
        vm.expectRevert(
            abi.encodeWithSelector(InheritanceVault.TokenProbeFailed.selector, address(probeToken), ProbeFailure.CALL_FAILED)
        );
        vault.addToken(address(probeToken));

        probeToken.setMode(ProbeToken.Mode.LONG_64);
        vm.prank(owner);
        vm.expectRevert(
            abi.encodeWithSelector(InheritanceVault.TokenProbeFailed.selector, address(probeToken), ProbeFailure.BAD_SIZE)
        );
        vault.addToken(address(probeToken));
    }

    function test_A15_ninthTokenReverts() public {
        address[] memory nine = new address[](9);
        for (uint256 i = 0; i < 9; ++i) {
            nine[i] = address(new MockERC20("T", "T"));
        }
        vault = _vaultWith(nine);

        vm.startPrank(owner);
        for (uint256 i = 0; i < 8; ++i) {
            vault.addToken(nine[i]);
        }
        vm.expectRevert(InheritanceVault.TooManyTokens.selector);
        vault.addToken(nine[8]);
        vm.stopPrank();
        assertEq(vault.tokenList().length, 8);
    }

    // ------------------------------------------------------------------ A36 and A33: what the delta check can and cannot do

    function test_A36_feeOnTransferDepositIsRejected() public {
        FeeOnTransferToken fee = new FeeOnTransferToken();
        vault = _vaultWith(_list(address(fee)));

        vm.startPrank(owner);
        vault.addToken(address(fee));
        fee.mint(owner, 1000e18);
        fee.approve(address(vault), 1000e18);
        vm.expectRevert(abi.encodeWithSelector(InheritanceVault.TransferAmountMismatch.selector, 1000e18, 990e18));
        vault.depositToken(address(fee), 1000e18);
        vm.stopPrank();
        assertEq(fee.balanceOf(address(vault)), 0);
    }

    /// @dev Documents a limit, not a feature: the balance-delta check passes for a rebasing token, because nothing
    ///      changes during the deposit transfer itself. Rebasing tokens are excluded by curation only.
    function test_A33_deltaCheckDoesNotDetectARebasingToken() public {
        RebasingToken reb = new RebasingToken();
        vault = _vaultWith(_list(address(reb)));

        vm.startPrank(owner);
        vault.addToken(address(reb));
        reb.mint(owner, 1000e18);
        reb.approve(address(vault), 1000e18);
        vault.depositToken(address(reb), 1000e18); // accepted
        vm.stopPrank();
        assertEq(reb.balanceOf(address(vault)), 1000e18);
    }

    function _rebasingVaultReadyToExecute() internal returns (RebasingToken reb) {
        reb = new RebasingToken();
        vault = _vaultWith(_list(address(reb)));
        _setBeneficiaries();
        _setGuardians();
        vm.startPrank(owner);
        vault.addToken(address(reb));
        reb.mint(owner, 1000e18);
        reb.approve(address(vault), 1000e18);
        vault.depositToken(address(reb), 1000e18);
        vm.stopPrank();
    }

    function test_A34_downwardRebaseAfterFinalizationOnlyAffectsThatToken() public {
        RebasingToken reb = _rebasingVaultReadyToExecute();
        _fund(10 ether, 0);
        _toExecuted();
        assertEq(vault.tokenInfo(address(reb)).snapshot, 1000e18);

        reb.setIndex(5e17); // every balance halves after the snapshot

        vm.prank(b1);
        vault.claimToken(address(reb)); // 500e18 is now the vault's entire balance
        assertEq(reb.balanceOf(b1), 500e18);

        vm.prank(b2);
        vm.expectRevert(); // nothing left for the later claimer
        vault.claimToken(address(reb));
        assertFalse(vault.hasClaimed(address(reb), b2));

        // the snapshot itself never changed, claimed totals never exceed it, and ETH is untouched
        TokenInfo memory info = vault.tokenInfo(address(reb));
        assertEq(info.snapshot, 1000e18);
        assertLe(info.claimedTotal, info.snapshot);
        vm.prank(b2);
        vault.claimETH();
        assertEq(b2.balance, 3 ether);
    }

    function test_A35_upwardRebaseAfterFinalizationChangesNothingForEntitlements() public {
        RebasingToken reb = _rebasingVaultReadyToExecute();
        _toExecuted();
        reb.setIndex(2e18);

        assertEq(vault.entitlement(address(reb), b1), 500e18);
        vm.prank(b1);
        vault.claimToken(address(reb));
        vm.prank(b2);
        vault.claimToken(address(reb));
        vm.prank(b3);
        vault.claimToken(address(reb));

        assertEq(vault.tokenInfo(address(reb)).snapshot, 1000e18);
        assertEq(reb.balanceOf(address(vault)), 1000e18); // surplus created by the rebase is unclaimable
    }

    function test_A35_downwardRebaseBeforeFinalizationIsReflectedInTheSnapshot() public {
        RebasingToken reb = _rebasingVaultReadyToExecute();
        reb.setIndex(5e17);
        _toExecuted();
        assertEq(vault.tokenInfo(address(reb)).snapshot, 500e18);
    }

    // ------------------------------------------------------------------ withdrawals

    function test_ownerWithdrawalsPayOnlyTheOwnerAndDoNotCountAsCheckIns() public {
        _addTokens();
        _fund(10 ether, 100e18);
        uint64 lastBefore = vault.lastCheckIn();
        vm.warp(block.timestamp + 10 days);

        uint256 ownerEthBefore = owner.balance;
        vm.startPrank(owner);
        vault.withdrawETH(4 ether);
        vault.withdrawToken(address(tokenA), 30e18);
        vm.stopPrank();

        assertEq(owner.balance, ownerEthBefore + 4 ether);
        assertEq(tokenA.balanceOf(owner), 30e18);
        assertEq(address(vault).balance, 6 ether);
        assertEq(uint256(vault.lastCheckIn()), uint256(lastBefore)); // not a check-in
    }

    function test_withdrawalRules() public {
        _fund(1 ether, 0);

        vm.prank(stranger);
        vm.expectRevert(InheritanceVault.NotOwner.selector);
        vault.withdrawETH(1);

        vm.startPrank(owner);
        vm.expectRevert(InheritanceVault.ZeroAmount.selector);
        vault.withdrawETH(0);
        vm.expectRevert(InheritanceVault.InsufficientBalance.selector);
        vault.withdrawETH(2 ether);
        vm.expectRevert(ZeroAddress.selector);
        vault.withdrawToken(address(0), 1);
        vm.stopPrank();
    }

    function test_ownerCanWithdrawAnyTokenIncludingOnesNotAllowlisted() public {
        tokenB.mint(address(vault), 25e18); // sent directly, never allowlisted
        vm.prank(owner);
        vault.withdrawToken(address(tokenB), 25e18);
        assertEq(tokenB.balanceOf(owner), 25e18);
    }

    function test_ownerCanWithdrawEvenDuringTheChallengeButNotAfterExecution() public {
        _configureAll();
        _fund(5 ether, 0);
        _reachQuorum();
        vm.prank(owner);
        vault.withdrawETH(1 ether); // still allowed before execution

        vm.warp(uint256(vault.quorumReachedAt()) + CHALLENGE);
        _finalize();
        vm.prank(owner);
        vm.expectRevert(InheritanceVault.AlreadyExecuted.selector);
        vault.withdrawETH(1 ether);
        vm.prank(owner);
        vm.expectRevert(InheritanceVault.AlreadyExecuted.selector);
        vault.withdrawToken(address(tokenA), 1);
    }

    // ------------------------------------------------------------------ A3, A1, A2: direct transfers

    function test_A3_directTokenTransferBeforeFinalizeIsCountedOnce() public {
        _configureAll();
        _fund(0, 1000e18);
        tokenA.mint(address(vault), 500e18); // sent directly
        _toExecuted();

        assertEq(vault.tokenInfo(address(tokenA)).snapshot, 1500e18);
        assertEq(vault.entitlement(address(tokenA), b1), 750e18);
        assertEq(vault.entitlement(address(tokenA), b2), 450e18);
        assertEq(vault.entitlement(address(tokenA), b3), 300e18);
    }

    function test_A1_directTokenTransferAfterFinalizeChangesNoEntitlement() public {
        _configureAll();
        _fund(0, 1000e18);
        _toExecuted();

        tokenA.mint(address(vault), 777e18); // donation after the snapshot
        assertEq(vault.tokenInfo(address(tokenA)).snapshot, 1000e18);
        assertEq(vault.entitlement(address(tokenA), b1), 500e18);

        vm.prank(b1);
        vault.claimToken(address(tokenA));
        vm.prank(b2);
        vault.claimToken(address(tokenA));
        vm.prank(b3);
        vault.claimToken(address(tokenA));

        assertEq(tokenA.balanceOf(b1), 500e18);
        assertEq(tokenA.balanceOf(b2), 300e18);
        assertEq(tokenA.balanceOf(b3), 200e18);
        assertEq(tokenA.balanceOf(address(vault)), 777e18); // surplus is unclaimable
        assertEq(vault.tokenInfo(address(tokenA)).claimedTotal, 1000e18);
    }

    function test_A2_forcedEthAfterFinalizeChangesNoEntitlementAndDirectSendsRevert() public {
        _configureAll();
        _fund(10 ether, 0);
        _toExecuted();
        assertEq(vault.ethSnapshot(), 10 ether);

        vm.deal(address(vault), address(vault).balance + 5 ether); // forced ETH, no receive() call
        assertEq(vault.ethSnapshot(), 10 ether);
        assertEq(vault.entitlement(address(0), b1), 5 ether);

        vm.deal(stranger, 1 ether);
        vm.prank(stranger);
        (bool ok,) = address(vault).call{value: 1}("");
        assertFalse(ok); // receive() reverts once executed

        vm.prank(b1);
        vault.claimETH();
        assertEq(b1.balance, 5 ether);
    }

    function test_depositTokenRevertsAfterExecution() public {
        _configureAll();
        _toExecuted();
        tokenA.mint(stranger, 1e18);
        vm.startPrank(stranger);
        tokenA.approve(address(vault), 1e18);
        vm.expectRevert(InheritanceVault.AlreadyExecuted.selector);
        vault.depositToken(address(tokenA), 1e18);
        vm.stopPrank();
    }

    // ------------------------------------------------------------------ A12: transfer misbehaviour is isolated

    function _badTokenVaultExecuted() internal returns (BadTransferToken bad) {
        bad = new BadTransferToken();
        vault = _vaultWith(_list(address(bad)));
        _setBeneficiaries();
        _setGuardians();
        vm.startPrank(owner);
        vault.addToken(address(bad));
        bad.mint(owner, 1000e18);
        bad.approve(address(vault), 1000e18);
        vault.depositToken(address(bad), 1000e18);
        vm.stopPrank();
        _fund(10 ether, 0);
        _toExecuted();
    }

    function test_A12_tokenThatRevertsOnTransferBlocksOnlyItsOwnClaims() public {
        BadTransferToken bad = _badTokenVaultExecuted();
        bad.setMode(BadTransferToken.Mode.REVERT);

        vm.prank(b1);
        vm.expectRevert();
        vault.claimToken(address(bad));
        assertFalse(vault.hasClaimed(address(bad), b1)); // the claim flag was rolled back

        vm.prank(b1);
        vault.claimETH(); // ETH is unaffected
        assertEq(b1.balance, 5 ether);
    }

    function test_A12_tokenThatReturnsFalseIsRejected() public {
        BadTransferToken bad = _badTokenVaultExecuted();
        bad.setMode(BadTransferToken.Mode.RETURN_FALSE);
        vm.prank(b1);
        vm.expectRevert();
        vault.claimToken(address(bad));
        assertFalse(vault.hasClaimed(address(bad), b1));
    }

    function test_A12_tokenThatReturnsNothingIsAccepted() public {
        BadTransferToken bad = _badTokenVaultExecuted();
        bad.setMode(BadTransferToken.Mode.NO_RETURN); // USDT style
        vm.prank(b1);
        vault.claimToken(address(bad));
        assertEq(bad.balanceOf(b1), 500e18);
        assertTrue(vault.hasClaimed(address(bad), b1));
    }
}
