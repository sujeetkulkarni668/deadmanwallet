// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

import {VaultFixture} from "./VaultFixture.t.sol";
import {ZeroAddress} from "../VaultTypes.sol";
import {InheritanceVault} from "../InheritanceVault.sol";
import {BeneficiaryActor} from "../test-support/BeneficiaryActor.sol";

/// @notice Claim rules: snapshot payouts, one claim per asset, alternate recipients, reentrancy. Covers A10, A11 and
///         A37 to A42. Not executed yet.
contract ClaimsTest is VaultFixture {
    event Claimed(address indexed beneficiary, address indexed recipient, address indexed asset, uint256 amount);

    // ------------------------------------------------------------------ payouts

    function test_claimsPayEntitlementsFromTheSnapshot() public {
        _configureAll();
        _fund(10 ether, 1000e18);
        _toExecuted();

        vm.prank(b1);
        vault.claimETH();
        vm.prank(b2);
        vault.claimETH();
        vm.prank(b3);
        vault.claimETH();
        vm.prank(b1);
        vault.claimToken(address(tokenA));
        vm.prank(b2);
        vault.claimToken(address(tokenA));
        vm.prank(b3);
        vault.claimToken(address(tokenA));

        assertEq(b1.balance, 5 ether);
        assertEq(b2.balance, 3 ether);
        assertEq(b3.balance, 2 ether);
        assertEq(tokenA.balanceOf(b1), 500e18);
        assertEq(tokenA.balanceOf(b2), 300e18);
        assertEq(tokenA.balanceOf(b3), 200e18);
        assertEq(vault.ethClaimedTotal(), 10 ether);
        assertEq(address(vault).balance, 0);
        assertTrue(vault.hasClaimed(address(0), b1));
        assertTrue(vault.hasClaimed(address(tokenA), b3));
    }

    /// @dev Rounding dust: 5 ETH-wei style amounts that do not divide evenly leave a remainder in the vault.
    function test_roundingDustStaysInTheVault() public {
        vm.prank(owner);
        vault.setBeneficiaries(_arr(b1, b2, b3), _shares(3333, 3333, 3334));
        _setGuardians();
        _fund(100, 0); // 100 wei
        _toExecuted();

        vm.prank(b1);
        vault.claimETH(); // floor(100 * 3333 / 10000) = 33
        vm.prank(b2);
        vault.claimETH(); // 33
        vm.prank(b3);
        vault.claimETH(); // floor(100 * 3334 / 10000) = 33

        assertEq(b1.balance + b2.balance + b3.balance, 99);
        assertEq(address(vault).balance, 1); // the dust stays in the vault
        assertLe(vault.ethClaimedTotal(), vault.ethSnapshot());
    }

    // ------------------------------------------------------------------ A10: claim rules

    function test_A10_claimBeforeExecutionReverts() public {
        _configureAll();
        _fund(1 ether, 0);
        vm.prank(b1);
        vm.expectRevert(InheritanceVault.NotExecuted.selector);
        vault.claimETH();

        _toClaimable(); // CLAIMABLE is not EXECUTED
        vm.prank(b1);
        vm.expectRevert(InheritanceVault.NotExecuted.selector);
        vault.claimToken(address(tokenA));
    }

    function test_A10_nonBeneficiaryCannotClaim() public {
        _configureAll();
        _fund(1 ether, 0);
        _toExecuted();
        vm.startPrank(stranger);
        vm.expectRevert(InheritanceVault.NotBeneficiary.selector);
        vault.claimETH();
        vm.expectRevert(InheritanceVault.NotBeneficiary.selector);
        vault.claimToken(address(tokenA));
        vm.stopPrank();
    }

    function test_A10_secondClaimOfTheSameAssetReverts() public {
        _configureAll();
        _fund(10 ether, 100e18);
        _toExecuted();

        vm.startPrank(b1);
        vault.claimETH();
        vm.expectRevert(InheritanceVault.AlreadyClaimed.selector);
        vault.claimETH();
        vault.claimToken(address(tokenA));
        vm.expectRevert(InheritanceVault.AlreadyClaimed.selector);
        vault.claimToken(address(tokenA));
        vm.stopPrank();
        assertEq(b1.balance, 5 ether);
    }

    function test_A10_unsnapshottedTokenCannotBeClaimed() public {
        _configureAll();
        _toExecuted();
        MockTokenHolder h = new MockTokenHolder();
        vm.prank(b1);
        vm.expectRevert(abi.encodeWithSelector(InheritanceVault.TokenNotSnapshotted.selector, address(h)));
        vault.claimToken(address(h));
    }

    function test_zeroValueClaimRevertsWithoutConsumingTheFlag() public {
        vm.prank(owner);
        vault.setBeneficiaries(_arr(b1, b2), _shares(9999, 1));
        _setGuardians();
        _fund(5000, 0); // b2: floor(5000 * 1 / 10000) = 0
        _toExecuted();

        vm.prank(b2);
        vm.expectRevert(InheritanceVault.NothingToClaim.selector);
        vault.claimETH();
        assertFalse(vault.hasClaimed(address(0), b2));

        vm.prank(b1);
        vault.claimETH();
        assertEq(b1.balance, 4999);
        assertEq(address(vault).balance, 1);
    }

    /// @dev Also proves the OpenZeppelin guard works in a clone, whose guard storage starts at zero: first calls succeed.
    function test_cloneReentrancyGuardAllowsNormalCalls() public {
        _configureAll();
        _fund(2 ether, 0);
        _toExecuted();
        vm.prank(b1);
        vault.claimETH();
        assertEq(b1.balance, 1 ether);
    }

    // ------------------------------------------------------------------ A37 to A41: alternate recipients

    function test_A37_claimETHToPaysTheRecipientAndConsumesTheClaim() public {
        _configureAll();
        _fund(10 ether, 100e18);
        _toExecuted();
        address cold = makeAddr("cold");
        address another = makeAddr("another");

        vm.expectEmit(true, true, true, true, address(vault));
        emit Claimed(b1, cold, address(0), 5 ether);
        vm.prank(b1);
        vault.claimETHTo(cold);

        assertEq(cold.balance, 5 ether);
        assertEq(b1.balance, 0);
        assertTrue(vault.hasClaimed(address(0), b1));

        // a later claim, to anyone, reverts
        vm.startPrank(b1);
        vm.expectRevert(InheritanceVault.AlreadyClaimed.selector);
        vault.claimETH();
        vm.expectRevert(InheritanceVault.AlreadyClaimed.selector);
        vault.claimETHTo(another);
        vm.stopPrank();
    }

    function test_A37_claimTokenToPaysTheRecipientAndConsumesTheClaim() public {
        _configureAll();
        _fund(0, 100e18);
        _toExecuted();
        address cold = makeAddr("cold");
        address another = makeAddr("another");

        vm.prank(b2);
        vault.claimTokenTo(address(tokenA), cold);
        assertEq(tokenA.balanceOf(cold), 30e18);
        assertEq(tokenA.balanceOf(b2), 0);

        vm.startPrank(b2);
        vm.expectRevert(InheritanceVault.AlreadyClaimed.selector);
        vault.claimToken(address(tokenA));
        vm.expectRevert(InheritanceVault.AlreadyClaimed.selector);
        vault.claimTokenTo(address(tokenA), another);
        vm.stopPrank();
    }

    function test_A38_nobodyElseCanClaimOnABeneficiarysBehalf() public {
        _configureAll();
        _fund(10 ether, 100e18);
        _toExecuted();
        address victimDestination = makeAddr("attackerWallet");

        address[4] memory outsiders = [owner, g1, stranger, address(this)];
        for (uint256 i = 0; i < outsiders.length; ++i) {
            vm.startPrank(outsiders[i]);
            vm.expectRevert(InheritanceVault.NotBeneficiary.selector);
            vault.claimETHTo(victimDestination);
            vm.expectRevert(InheritanceVault.NotBeneficiary.selector);
            vault.claimTokenTo(address(tokenA), victimDestination);
            vm.stopPrank();
        }
        assertEq(victimDestination.balance, 0);
    }

    function test_A39_invalidRecipientsRevert() public {
        _configureAll();
        _fund(10 ether, 100e18);
        _toExecuted();

        vm.startPrank(b1);
        vm.expectRevert(ZeroAddress.selector);
        vault.claimETHTo(address(0));
        vm.expectRevert(abi.encodeWithSelector(InheritanceVault.InvalidRecipient.selector, address(vault)));
        vault.claimETHTo(address(vault));
        vm.expectRevert(ZeroAddress.selector);
        vault.claimTokenTo(address(tokenA), address(0));
        vm.expectRevert(abi.encodeWithSelector(InheritanceVault.InvalidRecipient.selector, address(vault)));
        vault.claimTokenTo(address(tokenA), address(vault));
        vm.stopPrank();
        assertFalse(vault.hasClaimed(address(0), b1));
    }

    function test_A39_aRevertingRecipientRollsBackTheFlagSoTheBeneficiaryCanRetry() public {
        _configureAll();
        _fund(10 ether, 0);
        _toExecuted();
        BeneficiaryActor rejecting = new BeneficiaryActor();
        rejecting.configure(BeneficiaryActor.Mode.REJECT, vault);

        vm.prank(b1);
        vm.expectRevert(InheritanceVault.TransferFailed.selector);
        vault.claimETHTo(address(rejecting));
        assertFalse(vault.hasClaimed(address(0), b1));

        address cold = makeAddr("cold");
        vm.prank(b1);
        vault.claimETHTo(cold);
        assertEq(cold.balance, 5 ether);
    }

    /// @dev A40: a beneficiary that is a contract rejecting ETH is not stuck: it can route its share elsewhere.
    function test_A40_aBeneficiaryContractThatRejectsEthCanRedirectItsShare() public {
        BeneficiaryActor actor = new BeneficiaryActor();
        actor.configure(BeneficiaryActor.Mode.REJECT, vault);
        vm.prank(owner);
        vault.setBeneficiaries(_arr(address(actor), b2, b3), _shares(5000, 3000, 2000));
        _setGuardians();
        _fund(10 ether, 0);
        _toExecuted();

        vm.expectRevert(InheritanceVault.TransferFailed.selector);
        actor.claimETH(vault); // pays itself: rejected

        address cold = makeAddr("cold");
        actor.claimETHTo(vault, cold); // redirected: works
        assertEq(cold.balance, 5 ether);
    }

    // ------------------------------------------------------------------ A11: reentrancy

    function test_A11_reentrantClaimIsBlockedAndThePayoutHappensOnce() public {
        BeneficiaryActor actor = new BeneficiaryActor();
        actor.configure(BeneficiaryActor.Mode.REENTER_CLAIM_ETH, vault);
        vm.prank(owner);
        vault.setBeneficiaries(_arr(address(actor), b2, b3), _shares(5000, 3000, 2000));
        _setGuardians();
        _fund(10 ether, 0);
        _toExecuted();

        actor.claimETH(vault);

        assertTrue(actor.reentered());
        assertTrue(actor.reentrantCallFailed());
        assertEq(bytes4(actor.reentrantRevertData()), ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        assertEq(address(actor).balance, 5 ether); // paid exactly once
        assertEq(vault.ethClaimedTotal(), 5 ether);
    }

    // ------------------------------------------------------------------ A42: fuzz

    function testFuzz_A42_paidNeverExceedsTheSnapshotAndDustIsTiny(uint96 ethWei, uint16 shareA, address recipient)
        public
    {
        uint256 amount = bound(uint256(ethWei), 1, 1000 ether);
        uint16 a = uint16(bound(uint256(shareA), 1, 9999));
        vm.assume(uint160(recipient) > 0xffff); // not a precompile or tiny address
        vm.assume(recipient != address(vault) && recipient != b1 && recipient != b2 && recipient.code.length == 0);

        vm.prank(owner);
        vault.setBeneficiaries(_arr(b1, b2), _shares(a, 10_000 - a));
        _setGuardians();
        _fund(amount, 0);
        _toExecuted();

        uint256 paid;
        vm.prank(b1);
        try vault.claimETHTo(recipient) {
            paid += recipient.balance;
        } catch {}
        vm.prank(b2);
        try vault.claimETH() {
            paid += b2.balance;
        } catch {}

        assertLe(paid, vault.ethSnapshot());
        assertLe(vault.ethClaimedTotal(), vault.ethSnapshot());
        assertLe(vault.ethSnapshot() - vault.ethClaimedTotal(), 2); // dust is smaller than the beneficiary count
    }
}

/// @dev A contract that is never allowlisted anywhere; used only as an arbitrary token address.
contract MockTokenHolder {}
