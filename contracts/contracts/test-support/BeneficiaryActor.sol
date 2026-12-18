// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

import {InheritanceVault} from "../InheritanceVault.sol";

/// @notice TEST-ONLY contract that acts as a beneficiary. Its ETH receive hook can accept, reject, or try to
///         reenter `claimETH`. Used for reentrancy and stuck-recipient tests.
contract BeneficiaryActor {
    enum Mode {
        ACCEPT,
        REJECT,
        REENTER_CLAIM_ETH
    }

    Mode public mode;
    InheritanceVault public target;
    bool public reentered;
    bool public reentrantCallFailed;
    bytes public reentrantRevertData;

    function configure(Mode newMode, InheritanceVault vault) external {
        mode = newMode;
        target = vault;
    }

    function claimETH(InheritanceVault vault) external {
        vault.claimETH();
    }

    function claimETHTo(InheritanceVault vault, address recipient) external {
        vault.claimETHTo(recipient);
    }

    function claimToken(InheritanceVault vault, address token) external {
        vault.claimToken(token);
    }

    function claimTokenTo(InheritanceVault vault, address token, address recipient) external {
        vault.claimTokenTo(token, recipient);
    }

    receive() external payable {
        if (mode == Mode.REJECT) revert("rejecting ETH");
        if (mode == Mode.REENTER_CLAIM_ETH && !reentered) {
            reentered = true;
            try target.claimETH() {}
            catch (bytes memory data) {
                reentrantCallFailed = true;
                reentrantRevertData = data;
            }
        }
    }
}
