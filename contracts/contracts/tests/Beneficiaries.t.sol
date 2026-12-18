// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {VaultFixture} from "./VaultFixture.t.sol";
import {ZeroAddress} from "../VaultTypes.sol";
import {InheritanceVault} from "../InheritanceVault.sol";

/// @notice Beneficiary allocation rules. Covers the beneficiary parts of A23. Not executed yet.
contract BeneficiariesTest is VaultFixture {
    function test_validListIsStored() public {
        _setBeneficiaries();
        (address[] memory accounts, uint16[] memory shares) = vault.beneficiaries();
        assertEq(accounts.length, 3);
        assertEq(accounts[0], b1);
        assertEq(uint256(shares[0]), 5000);
        assertEq(uint256(vault.bpsOf(b2)), 3000);
        assertEq(uint256(vault.bpsOf(b3)), 2000);
        assertEq(vault.beneficiaryCount(), 3);
    }

    function test_tenBeneficiariesAreAllowed() public {
        address[] memory accounts = new address[](10);
        uint16[] memory shares = new uint16[](10);
        for (uint256 i = 0; i < 10; ++i) {
            accounts[i] = address(uint160(0x9000 + i));
            shares[i] = 1000;
        }
        vm.prank(owner);
        vault.setBeneficiaries(accounts, shares);
        assertEq(vault.beneficiaryCount(), 10);
    }

    function test_moreThanTenRevert() public {
        address[] memory accounts = new address[](11);
        uint16[] memory shares = new uint16[](11);
        for (uint256 i = 0; i < 11; ++i) {
            accounts[i] = address(uint160(0x9000 + i));
            shares[i] = 900;
        }
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(InheritanceVault.TooManyBeneficiaries.selector, uint256(11)));
        vault.setBeneficiaries(accounts, shares);
    }

    function test_lengthMismatchReverts() public {
        vm.prank(owner);
        vm.expectRevert(InheritanceVault.LengthMismatch.selector);
        vault.setBeneficiaries(_arr(b1, b2), _shares(5000, 3000, 2000));
    }

    function test_zeroAddressReverts() public {
        vm.prank(owner);
        vm.expectRevert(ZeroAddress.selector);
        vault.setBeneficiaries(_arr(b1, address(0)), _shares(5000, 5000));
    }

    function test_duplicateReverts() public {
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(InheritanceVault.DuplicateBeneficiary.selector, b1));
        vault.setBeneficiaries(_arr(b1, b2, b1), _shares(5000, 3000, 2000));
    }

    function test_zeroAllocationReverts() public {
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(InheritanceVault.ZeroAllocation.selector, b2));
        vault.setBeneficiaries(_arr(b1, b2), _shares(10000, 0));
    }

    function test_totalMustEqualExactlyTenThousand() public {
        vm.startPrank(owner);
        vm.expectRevert(abi.encodeWithSelector(InheritanceVault.AllocationNotComplete.selector, uint256(9999)));
        vault.setBeneficiaries(_arr(b1, b2), _shares(5000, 4999));

        vm.expectRevert(abi.encodeWithSelector(InheritanceVault.AllocationNotComplete.selector, uint256(10001)));
        vault.setBeneficiaries(_arr(b1, b2), _shares(5000, 5001));
        vm.stopPrank();
    }

    function test_emptyListClears() public {
        _setBeneficiaries();
        address[] memory none = new address[](0);
        uint16[] memory noShares = new uint16[](0);
        vm.prank(owner);
        vault.setBeneficiaries(none, noShares);
        assertEq(vault.beneficiaryCount(), 0);
        assertEq(uint256(vault.bpsOf(b1)), 0);
    }

    function test_failedUpdateKeepsTheOldList() public {
        _setBeneficiaries();
        vm.prank(owner);
        vm.expectRevert(abi.encodeWithSelector(InheritanceVault.AllocationNotComplete.selector, uint256(9000)));
        vault.setBeneficiaries(_arr(b1, b2), _shares(4000, 5000));

        assertEq(vault.beneficiaryCount(), 3);
        assertEq(uint256(vault.bpsOf(b1)), 5000);
    }

    function test_replacingTheListRemovesOldEntries() public {
        _setBeneficiaries();
        vm.prank(owner);
        vault.setBeneficiaries(_arr(b2, stranger), _shares(6000, 4000));
        assertEq(uint256(vault.bpsOf(b1)), 0);
        assertEq(uint256(vault.bpsOf(b2)), 6000);
        assertEq(uint256(vault.bpsOf(stranger)), 4000);
        assertEq(vault.beneficiaryCount(), 2);
    }
}
