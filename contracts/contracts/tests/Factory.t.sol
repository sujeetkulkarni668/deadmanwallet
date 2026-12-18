// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";

import {VaultFixture} from "./VaultFixture.t.sol";
import {SecurityProfile, Stage, Timings, Bounds, ZeroAddress} from "../VaultTypes.sol";
import {TimingLib} from "../TimingLib.sol";
import {InheritanceVault} from "../InheritanceVault.sol";
import {VaultFactoryBase} from "../VaultFactoryBase.sol";
import {ProductionVaultFactory} from "../ProductionVaultFactory.sol";
import {DemoVaultFactory} from "../DemoVaultFactory.sol";
import {LegacyManager} from "../LegacyManager.sol";
import {IVaultFactory} from "../interfaces/IVaultFactory.sol";
import {IInheritanceVault} from "../interfaces/IInheritanceVault.sol";
import {MockERC20} from "../test-support/MockERC20.sol";
import {MaliciousVaultCreator} from "../test-support/MaliciousVaultCreator.sol";

/// @notice Factory creation, clone initialization, chain gating and curated-list validation. Covers A16, A54, A55,
///         A56 (partly), A58 and A59. The predicted-address part of A56 and A57 are TypeScript tests. Not executed yet.
contract FactoryTest is VaultFixture {
    event VaultCreated(address indexed owner, address indexed vault, SecurityProfile profile, Timings timings);

    function _demoTimings() internal pure returns (Timings memory) {
        return Timings({checkInInterval: 5 minutes, warningWindow: 1 minutes, gracePeriod: 2 minutes, challengePeriod: 2 minutes});
    }

    function _noTokens() internal pure returns (address[] memory) {
        return new address[](0);
    }

    // ------------------------------------------------------------------ creation and registry

    function test_createVaultRegistersEmitsAndSetsTheCallerAsOwner() public {
        address alice = makeAddr("alice");
        Timings memory t = _prodTimings();

        vm.expectEmit(true, false, false, true, address(factory));
        emit VaultCreated(alice, address(0), SecurityProfile.PRODUCTION, t);
        InheritanceVault v = _createVault(alice, t);

        assertEq(v.owner(), alice);
        assertTrue(factory.isVault(address(v)));
        assertFalse(factory.isVault(address(factory.implementation())));
        assertEq(factory.vaultsOf(alice).length, 1);
        assertEq(factory.vaultsOf(alice)[0], address(v));
        assertEq(factory.vaultCount(), 2); // the fixture vault plus this one
        assertEq(factory.vaultAt(1), address(v));
        assertTrue(v.securityProfile() == SecurityProfile.PRODUCTION);
        assertEq(uint256(v.lastCheckIn()), block.timestamp);
    }

    function test_oneOwnerCanCreateSeveralIndependentVaults() public {
        InheritanceVault second = _createVault(owner, _prodTimings());
        assertTrue(address(second) != address(vault));
        assertEq(factory.vaultsOf(owner).length, 2);

        vm.prank(owner);
        second.setGuardians(_arr(g1, g2, g3), 2);
        assertEq(second.guardianCount(), 3);
        assertEq(vault.guardianCount(), 0); // the first vault is untouched
    }

    function test_profileAndBoundsAreCompileTimeConstants() public {
        DemoVaultFactory demo = new DemoVaultFactory(_noTokens());
        assertTrue(factory.securityProfile() == SecurityProfile.PRODUCTION);
        assertTrue(demo.securityProfile() == SecurityProfile.DEMO);

        Bounds memory p = factory.bounds();
        assertEq(uint256(p.minInterval), 30 days);
        assertEq(uint256(p.minWarning), 3 days);
        assertEq(uint256(p.minGrace), 14 days);
        assertEq(uint256(p.minChallenge), 7 days);

        Bounds memory d = demo.bounds();
        assertEq(uint256(d.minInterval), 5 minutes);
        assertEq(uint256(d.minWarning), 1 minutes);
        assertEq(uint256(d.minGrace), 2 minutes);
        assertEq(uint256(d.minChallenge), 2 minutes);
    }

    function test_demoFactoryAcceptsDemoTimingsAndProductionRejectsThem() public {
        DemoVaultFactory demo = new DemoVaultFactory(_noTokens());
        vm.prank(owner);
        InheritanceVault v = InheritanceVault(payable(demo.createVault(_demoTimings())));
        assertTrue(v.securityProfile() == SecurityProfile.DEMO);

        vm.prank(owner);
        vm.expectRevert(TimingLib.IntervalBelowFloor.selector);
        factory.createVault(_demoTimings());
    }

    function test_eachFactoryDeploysItsOwnLockedImplementation() public {
        DemoVaultFactory demo = new DemoVaultFactory(_noTokens());
        assertTrue(factory.implementation() != demo.implementation());
        assertTrue(factory.implementation().code.length > 0);
    }

    // ------------------------------------------------------------------ A54, A55: initialization

    function test_A54_aCreatedCloneCannotBeInitializedAgainByAnyone() public {
        Bounds memory b = factory.bounds();
        vm.prank(stranger);
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        vault.initialize(stranger, SecurityProfile.PRODUCTION, b, _prodTimings());

        vm.prank(owner);
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        vault.initialize(owner, SecurityProfile.PRODUCTION, b, _prodTimings());
        assertEq(vault.owner(), owner);
    }

    function test_A55_theImplementationIsLockedAgainstDirectInitialization() public {
        IInheritanceVault impl = IInheritanceVault(factory.implementation());
        Bounds memory b = factory.bounds();
        vm.prank(stranger);
        vm.expectRevert(Initializable.InvalidInitialization.selector);
        impl.initialize(stranger, SecurityProfile.PRODUCTION, b, _prodTimings());
        assertEq(impl.owner(), address(0));
    }

    function test_initializeRejectsBadInputsOnAFreshClone() public {
        address clone = Clones.clone(factory.implementation());
        Bounds memory b = factory.bounds();

        vm.expectRevert(ZeroAddress.selector);
        IInheritanceVault(clone).initialize(address(0), SecurityProfile.PRODUCTION, b, _prodTimings());

        vm.expectRevert(InheritanceVault.InvalidProfile.selector);
        IInheritanceVault(clone).initialize(stranger, SecurityProfile.UNSET, b, _prodTimings());
    }

    // ------------------------------------------------------------------ A56: failed creation leaves nothing behind

    function test_A56_invalidCreationRevertsCompletely() public {
        uint256 countBefore = factory.vaultCount();
        Timings memory bad = Timings({checkInInterval: 30 days, warningWindow: 30 days, gracePeriod: 14 days, challengePeriod: 7 days});

        vm.recordLogs();
        vm.prank(owner);
        vm.expectRevert(TimingLib.WarningNotBelowInterval.selector);
        factory.createVault(bad);

        assertEq(vm.getRecordedLogs().length, 0);
        assertEq(factory.vaultCount(), countBefore);
        assertEq(factory.vaultsOf(owner).length, 1); // only the fixture vault
    }

    // ------------------------------------------------------------------ A58, A59: impersonation and re-initialization

    function test_A58_aThirdPartyCloneIsNotRegisteredAndTheRegistryRefusesIt() public {
        address attacker = makeAddr("attacker");
        address fake = Clones.clone(factory.implementation());
        Bounds memory weak = Bounds({minInterval: 1, minWarning: 1, minGrace: 1, minChallenge: 1});
        Timings memory t = Timings({checkInInterval: 10, warningWindow: 5, gracePeriod: 1, challengePeriod: 1});
        IInheritanceVault(fake).initialize(attacker, SecurityProfile.PRODUCTION, weak, t); // possible, but...

        assertFalse(factory.isVault(fake)); // ...it is not a registered vault

        LegacyManager registry = new LegacyManager(IVaultFactory(address(factory)));
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(LegacyManager.UnknownVault.selector, fake));
        registry.commit(fake, bytes32(uint256(1)));
    }

    function test_A59_aMaliciousOwnerContractCannotReinitializeInTheSameTransaction() public {
        MaliciousVaultCreator attacker = new MaliciousVaultCreator();
        attacker.attack(IVaultFactory(address(factory)), _prodTimings());

        address created = attacker.createdVault();
        assertFalse(attacker.reinitializationSucceeded());
        assertTrue(factory.isVault(created));
        assertEq(InheritanceVault(payable(created)).owner(), address(attacker)); // owner is always the caller
        assertTrue(InheritanceVault(payable(created)).securityProfile() == SecurityProfile.PRODUCTION);
    }

    // ------------------------------------------------------------------ A16: chain gate

    function test_A16_demoFactoryIsAllowedOnLocalAndSepolia() public {
        new DemoVaultFactory(_noTokens()); // chain id 31337 in the test runner
        vm.chainId(11155111);
        new DemoVaultFactory(_noTokens());
    }

    function test_A16_demoFactoryRevertsOnEveryOtherChain() public {
        uint256[3] memory chains = [uint256(1), 137, 8453];
        for (uint256 i = 0; i < chains.length; ++i) {
            vm.chainId(chains[i]);
            vm.expectRevert(abi.encodeWithSelector(DemoVaultFactory.UnsupportedChain.selector, chains[i]));
            new DemoVaultFactory(_noTokens());
        }
    }

    function test_productionFactoryHasNoChainRestriction() public {
        vm.chainId(1);
        new ProductionVaultFactory(_noTokens());
    }

    // ------------------------------------------------------------------ curated token list

    function test_curatedListIsReadableAndImmutable() public {
        address[] memory listed = factory.supportedTokens();
        assertEq(listed.length, 3);
        assertTrue(factory.isSupportedToken(address(tokenA)));
        assertFalse(factory.isSupportedToken(stranger));
    }

    function test_curatedListValidation() public {
        address[] memory withZero = new address[](1);
        vm.expectRevert(ZeroAddress.selector);
        new ProductionVaultFactory(withZero);

        address[] memory noCode = new address[](1);
        noCode[0] = stranger;
        vm.expectRevert(abi.encodeWithSelector(VaultFactoryBase.TokenHasNoCode.selector, stranger));
        new ProductionVaultFactory(noCode);

        address[] memory dup = new address[](2);
        dup[0] = address(tokenA);
        dup[1] = address(tokenA);
        vm.expectRevert(abi.encodeWithSelector(VaultFactoryBase.DuplicateSupportedToken.selector, address(tokenA)));
        new ProductionVaultFactory(dup);
    }

    function test_curatedListSizeBounds() public {
        address[] memory thirtyTwo = new address[](32);
        for (uint256 i = 0; i < 32; ++i) {
            thirtyTwo[i] = address(new MockERC20("T", "T"));
        }
        ProductionVaultFactory ok = new ProductionVaultFactory(thirtyTwo);
        assertEq(ok.supportedTokens().length, 32);

        address[] memory thirtyThree = new address[](33);
        for (uint256 i = 0; i < 32; ++i) {
            thirtyThree[i] = thirtyTwo[i];
        }
        thirtyThree[32] = address(new MockERC20("T", "T"));
        vm.expectRevert(abi.encodeWithSelector(VaultFactoryBase.TooManySupportedTokens.selector, uint256(33)));
        new ProductionVaultFactory(thirtyThree);

        // an empty list is allowed
        ProductionVaultFactory empty = new ProductionVaultFactory(_noTokens());
        assertEq(empty.supportedTokens().length, 0);
    }
}
