// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";

import {Stage, SecurityProfile, Timings, Bounds} from "../VaultTypes.sol";
import {InheritanceVault} from "../InheritanceVault.sol";
import {ProductionVaultFactory} from "../ProductionVaultFactory.sol";
import {MockERC20} from "../test-support/MockERC20.sol";
import {ProbeToken} from "../test-support/ProbeToken.sol";

/// @notice Shared setup for vault tests: a production factory with three curated tokens, one vault owned by `owner`,
///         named actors, and helpers that move the vault through its lifecycle.
/// @dev IMPORTANT for authors: `vm.prank` applies to the NEXT external call. Never put an external call (such as
///      `vault.reviewRound()`) inside the argument list of a pranked call; read values into locals first.
abstract contract VaultFixture is Test {
    uint64 internal constant INTERVAL = 30 days;
    uint64 internal constant WARNING = 3 days;
    uint64 internal constant GRACE = 14 days;
    uint64 internal constant CHALLENGE = 7 days;

    ProductionVaultFactory internal factory;
    InheritanceVault internal vault;
    MockERC20 internal tokenA;
    MockERC20 internal tokenB;
    ProbeToken internal probeToken;

    address internal owner;
    address internal g1;
    address internal g2;
    address internal g3;
    address internal b1;
    address internal b2;
    address internal b3;
    address internal stranger;

    function setUp() public virtual {
        owner = makeAddr("owner");
        g1 = makeAddr("guardian1");
        g2 = makeAddr("guardian2");
        g3 = makeAddr("guardian3");
        b1 = makeAddr("beneficiary1");
        b2 = makeAddr("beneficiary2");
        b3 = makeAddr("beneficiary3");
        stranger = makeAddr("stranger");

        tokenA = new MockERC20("Token A", "TKA");
        tokenB = new MockERC20("Token B", "TKB");
        probeToken = new ProbeToken();

        address[] memory list = new address[](3);
        list[0] = address(tokenA);
        list[1] = address(tokenB);
        list[2] = address(probeToken);
        factory = new ProductionVaultFactory(list);

        vault = _createVault(owner, _prodTimings());
        vm.deal(owner, 1000 ether);
    }

    // ------------------------------------------------------------------ builders

    function _prodTimings() internal pure returns (Timings memory) {
        return Timings({checkInInterval: INTERVAL, warningWindow: WARNING, gracePeriod: GRACE, challengePeriod: CHALLENGE});
    }

    function _createVault(address who, Timings memory t) internal returns (InheritanceVault v) {
        vm.prank(who);
        v = InheritanceVault(payable(factory.createVault(t)));
    }

    function _arr(address a) internal pure returns (address[] memory r) {
        r = new address[](1);
        r[0] = a;
    }

    function _arr(address a, address b) internal pure returns (address[] memory r) {
        r = new address[](2);
        r[0] = a;
        r[1] = b;
    }

    function _arr(address a, address b, address c) internal pure returns (address[] memory r) {
        r = new address[](3);
        r[0] = a;
        r[1] = b;
        r[2] = c;
    }

    function _shares(uint16 a, uint16 b, uint16 c) internal pure returns (uint16[] memory r) {
        r = new uint16[](3);
        r[0] = a;
        r[1] = b;
        r[2] = c;
    }

    function _shares(uint16 a, uint16 b) internal pure returns (uint16[] memory r) {
        r = new uint16[](2);
        r[0] = a;
        r[1] = b;
    }

    // ------------------------------------------------------------------ configuration helpers

    function _setBeneficiaries() internal {
        vm.prank(owner);
        vault.setBeneficiaries(_arr(b1, b2, b3), _shares(5000, 3000, 2000));
    }

    function _setGuardians() internal {
        vm.prank(owner);
        vault.setGuardians(_arr(g1, g2, g3), 2);
    }

    function _addTokens() internal {
        vm.startPrank(owner);
        vault.addToken(address(tokenA));
        vault.addToken(address(tokenB));
        vm.stopPrank();
    }

    function _configureAll() internal {
        _setBeneficiaries();
        _setGuardians();
        _addTokens();
    }

    /// @dev Deposits `ethAmount` of ETH and `tokenAmount` of tokenA into the vault from the owner.
    function _fund(uint256 ethAmount, uint256 tokenAmount) internal {
        vm.startPrank(owner);
        if (ethAmount > 0) {
            (bool ok,) = address(vault).call{value: ethAmount}("");
            require(ok, "eth deposit failed");
        }
        if (tokenAmount > 0) {
            tokenA.mint(owner, tokenAmount);
            tokenA.approve(address(vault), tokenAmount);
            vault.depositToken(address(tokenA), tokenAmount);
        }
        vm.stopPrank();
    }

    // ------------------------------------------------------------------ lifecycle helpers

    function _warpToReview() internal {
        vm.warp(uint256(vault.lastCheckIn()) + INTERVAL + GRACE);
    }

    function _approve(address guardian) internal {
        uint64 round = vault.reviewRound();
        vm.prank(guardian);
        vault.approve(round);
    }

    function _reachQuorum() internal {
        _warpToReview();
        _approve(g1);
        _approve(g2);
    }

    function _toClaimable() internal {
        _reachQuorum();
        vm.warp(uint256(vault.quorumReachedAt()) + CHALLENGE);
    }

    function _finalize() internal {
        vm.prank(stranger);
        vault.finalize();
    }

    function _toExecuted() internal {
        _toClaimable();
        _finalize();
    }
}
