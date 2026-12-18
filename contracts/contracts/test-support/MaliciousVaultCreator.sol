// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {SecurityProfile, Bounds, Timings} from "../VaultTypes.sol";
import {IVaultFactory} from "../interfaces/IVaultFactory.sol";
import {IInheritanceVault} from "../interfaces/IInheritanceVault.sol";

/// @notice TEST-ONLY. Creates a vault and, in the same transaction, tries to initialize the new clone again.
contract MaliciousVaultCreator {
    address public createdVault;
    bool public reinitializationSucceeded;

    function attack(IVaultFactory factory, Timings calldata timings) external {
        address vault = factory.createVault(timings);
        createdVault = vault;
        try IInheritanceVault(vault)
            .initialize(
                address(this),
                SecurityProfile.DEMO,
                Bounds({minInterval: 1, minWarning: 1, minGrace: 1, minChallenge: 1}),
                Timings({checkInInterval: 10, warningWindow: 5, gracePeriod: 2, challengePeriod: 2})
            ) {
            reinitializationSucceeded = true;
        } catch {
            reinitializationSucceeded = false;
        }
    }
}
