// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Vm} from "forge-std/Vm.sol";

import {VaultFixture} from "./VaultFixture.t.sol";
import {LegacyManager} from "../LegacyManager.sol";
import {InheritanceVault} from "../InheritanceVault.sol";
import {IVaultFactory} from "../interfaces/IVaultFactory.sol";
import {LegacyCommitmentHarness} from "../test-support/LegacyCommitmentHarness.sol";

/// @notice LegacyManager commitment binding. Covers A61 to A68. Not executed yet.
/// @dev The golden vector below was computed OFFLINE with an independent Keccak-256 implementation (see
///      shared/test-vectors/legacy-commitment.json). It has not yet been checked against this contract: this test is
///      the first check, and the TypeScript side must reproduce the same value.
contract LegacyTest is VaultFixture {
    bytes32 internal constant GOLDEN_TYPEHASH = 0x09ee1a89318801b34e1e95a95b019b760bcfeca8c75aae8a1fbe0e7e49f9f303;
    bytes32 internal constant GOLDEN_COMMITMENT = 0xbf03d382dcf4f2bc4014ec2997c48e9770c9e5ec3661e37e9ded2af426a05df6;

    struct Fields {
        uint256 chainId;
        uint16 version;
        address registry;
        address vault;
        address owner;
        uint256 sequence;
        bytes32 manifestHash;
    }

    LegacyManager internal registry;
    LegacyCommitmentHarness internal harness;
    bytes32 internal constant HASH = keccak256("encrypted manifest v1");

    function setUp() public override {
        super.setUp();
        registry = new LegacyManager(IVaultFactory(address(factory)));
        harness = new LegacyCommitmentHarness(IVaultFactory(address(factory)));
    }

    function _compute(Fields memory f) internal view returns (bytes32) {
        return harness.computeFor(f.chainId, f.version, f.registry, f.vault, f.owner, f.sequence, f.manifestHash);
    }

    function _commit(LegacyManager r, InheritanceVault v, bytes32 h) internal returns (uint256 seq, bytes32 c) {
        vm.prank(owner);
        (seq, c) = r.commit(address(v), h);
    }

    // ------------------------------------------------------------------ A61

    function test_A61_typehashMatchesTheDocumentedString() public view {
        assertEq(registry.COMMITMENT_TYPEHASH(), GOLDEN_TYPEHASH);
        assertEq(
            registry.COMMITMENT_TYPEHASH(),
            keccak256(
                "DeadMansWalletLegacyCommitment(uint16 version,uint256 chainId,address registry,address vault,address owner,uint256 sequence,bytes32 manifestHash)"
            )
        );
    }

    function test_A61_goldenVectorIsReproduced() public view {
        Fields memory f = Fields({
            chainId: 31337,
            version: 1,
            registry: 0x1111111111111111111111111111111111111111,
            vault: 0x2222222222222222222222222222222222222222,
            owner: 0x3333333333333333333333333333333333333333,
            sequence: 1,
            manifestHash: 0x4444444444444444444444444444444444444444444444444444444444444444
        });
        assertEq(_compute(f), GOLDEN_COMMITMENT);
    }

    function test_A61_viewMatchesTheFormulaAtTheCurrentChainAndRegistry() public {
        bytes32 viaView = registry.computeCommitment(1, address(vault), owner, 1, HASH);
        bytes32 viaHarness = harness.computeFor(block.chainid, 1, address(registry), address(vault), owner, 1, HASH);
        assertEq(viaView, viaHarness);
    }

    // ------------------------------------------------------------------ A62: every field is bound

    function testFuzz_A62_changingAnySingleFieldChangesTheCommitment(uint256 a, uint256 b, uint256 c, uint8 which) public view {
        Fields memory f = Fields({
            chainId: a,
            version: uint16(b),
            registry: address(uint160(uint256(keccak256(abi.encode(c, uint8(1)))))),
            vault: address(uint160(uint256(keccak256(abi.encode(c, uint8(2)))))),
            owner: address(uint160(uint256(keccak256(abi.encode(c, uint8(3)))))),
            sequence: b >> 16,
            manifestHash: keccak256(abi.encode(c, uint8(4)))
        });
        bytes32 base = _compute(f);

        uint8 pick = which % 7;
        if (pick == 0) f.chainId = f.chainId ^ 1;
        else if (pick == 1) f.version = f.version ^ 1;
        else if (pick == 2) f.registry = address(uint160(f.registry) ^ 1);
        else if (pick == 3) f.vault = address(uint160(f.vault) ^ 1);
        else if (pick == 4) f.owner = address(uint160(f.owner) ^ 1);
        else if (pick == 5) f.sequence = f.sequence ^ 1;
        else f.manifestHash = f.manifestHash ^ bytes32(uint256(1));

        assertTrue(base != _compute(f));
    }

    // ------------------------------------------------------------------ A63, A64, A65: no replay

    function test_A63_theSameManifestHashGivesDifferentCommitmentsOnDifferentVaults() public {
        InheritanceVault second = _createVault(owner, _prodTimings());
        (, bytes32 cA) = _commit(registry, vault, HASH);
        (, bytes32 cB) = _commit(registry, second, HASH);
        assertTrue(cA != cB);

        assertTrue(registry.verify(address(vault), 1, 1, HASH));
        assertTrue(registry.verify(address(second), 1, 1, HASH));
        // a commitment is only valid for its own vault and its own sequence
        assertFalse(registry.verify(address(second), 2, 1, HASH));
        assertEq(registry.commitments(address(vault), 1), cA);
    }

    function test_A64_aDifferentChainIdGivesADifferentCommitment() public view {
        bytes32 here = harness.computeFor(31337, 1, address(registry), address(vault), owner, 1, HASH);
        bytes32 mainnet = harness.computeFor(1, 1, address(registry), address(vault), owner, 1, HASH);
        bytes32 sepolia = harness.computeFor(11155111, 1, address(registry), address(vault), owner, 1, HASH);
        assertTrue(here != mainnet);
        assertTrue(here != sepolia);
        assertTrue(mainnet != sepolia);
    }

    function test_A65_aSecondRegistryGivesADifferentCommitmentForTheSameInputs() public {
        LegacyManager other = new LegacyManager(IVaultFactory(address(factory)));
        (, bytes32 first) = _commit(registry, vault, HASH);
        (, bytes32 second) = _commit(other, vault, HASH);
        assertTrue(first != second);
        // the first registry does not accept the second registry's commitment
        assertFalse(other.verify(address(vault), 1, 1, keccak256("something else")));
    }

    // ------------------------------------------------------------------ A66: sequence and version

    function test_A66_sequenceIncreasesByExactlyOneAndVersionIsBound() public {
        (uint256 s1, bytes32 c1) = _commit(registry, vault, HASH);
        (uint256 s2, bytes32 c2) = _commit(registry, vault, HASH); // same hash again is allowed
        assertEq(s1, 1);
        assertEq(s2, 2);
        assertTrue(c1 != c2);
        assertEq(registry.latestSequence(address(vault)), 2);

        assertTrue(registry.verify(address(vault), 1, 1, HASH));
        assertTrue(registry.verify(address(vault), 2, 1, HASH));
        assertFalse(registry.verify(address(vault), 3, 1, HASH)); // not committed
        assertFalse(registry.verify(address(vault), 1, 2, HASH)); // wrong version
        assertFalse(registry.verify(address(vault), 1, 1, keccak256("different manifest")));
    }

    // ------------------------------------------------------------------ A67: authorization

    function test_A67_onlyTheVaultOwnerMayCommit() public {
        vm.prank(stranger);
        vm.expectRevert(LegacyManager.NotVaultOwner.selector);
        registry.commit(address(vault), HASH);

        vm.prank(g1);
        vm.expectRevert(LegacyManager.NotVaultOwner.selector);
        registry.commit(address(vault), HASH);
    }

    function test_A67_unknownVaultsAndZeroHashesAreRejected() public {
        address notAVault = address(0xBEEF);
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(LegacyManager.UnknownVault.selector, notAVault));
        registry.commit(notAVault, HASH);

        vm.prank(owner);
        vm.expectRevert(LegacyManager.ZeroManifestHash.selector);
        registry.commit(address(vault), bytes32(0));
    }

    function test_A67_anExecutedVaultCannotCommit() public {
        _configureAll();
        _toExecuted();
        vm.prank(owner);
        vm.expectRevert(LegacyManager.VaultExecuted.selector);
        registry.commit(address(vault), HASH);
    }

    function test_verifyIsFalseForUnregisteredVaults() public view {
        assertFalse(registry.verify(address(0xBEEF), 1, 1, HASH));
    }

    // ------------------------------------------------------------------ A68: nothing sensitive is published

    function test_A68_theEventCarriesOnlyTheBoundCommitment() public {
        vm.recordLogs();
        (uint256 seq, bytes32 commitment) = _commit(registry, vault, HASH);
        Vm.Log[] memory logs = vm.getRecordedLogs();

        assertEq(logs.length, 1);
        assertEq(logs[0].emitter, address(registry));
        assertEq(logs[0].topics.length, 4); // signature, vault, owner, sequence
        assertEq(uint256(logs[0].topics[3]), seq);
        assertEq(logs[0].data.length, 64); // version and commitment only
        (uint16 version, bytes32 emitted) = abi.decode(logs[0].data, (uint16, bytes32));
        assertEq(uint256(version), 1);
        assertEq(emitted, commitment);

        // the manifest hash itself appears nowhere in the log
        for (uint256 i = 0; i < logs[0].topics.length; ++i) {
            assertTrue(logs[0].topics[i] != HASH);
        }
        assertTrue(emitted != HASH);
    }
}
