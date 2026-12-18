// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

/// @notice TEST-ONLY. A token whose `balanceOf` can be switched into misbehaving modes to exercise TokenProbeLib.
///         Never deploy this contract to a real network.
/// @dev Every call that is not `setMode` or `setBalance` (including `balanceOf(address)`) lands in `fallback`,
///      which behaves according to `mode`.
contract ProbeToken {
    enum Mode {
        HONEST, // returns exactly 32 bytes holding `balanceToReport`
        REVERT, // reverts with no data
        REVERT_BOMB, // reverts with 50,000 bytes of data
        EMPTY, // returns 0 bytes
        SHORT_31, // returns 31 bytes
        LONG_33, // returns 33 bytes
        LONG_64, // returns 64 bytes
        RETURN_BOMB, // returns 50,000 bytes
        LOOP, // never returns: burns all forwarded gas
        MAX // returns type(uint256).max
    }

    Mode public mode;
    uint256 public balanceToReport;

    function setMode(Mode newMode) external {
        mode = newMode;
    }

    function setBalance(uint256 newBalance) external {
        balanceToReport = newBalance;
    }

    fallback() external {
        Mode m = mode;
        uint256 b = balanceToReport;

        if (m == Mode.HONEST) {
            assembly {
                mstore(0x00, b)
                return(0x00, 0x20)
            }
        } else if (m == Mode.REVERT) {
            assembly {
                revert(0x00, 0x00)
            }
        } else if (m == Mode.REVERT_BOMB) {
            assembly {
                revert(0x00, 50000)
            }
        } else if (m == Mode.EMPTY) {
            assembly {
                return(0x00, 0x00)
            }
        } else if (m == Mode.SHORT_31) {
            assembly {
                mstore(0x00, b)
                return(0x00, 31)
            }
        } else if (m == Mode.LONG_33) {
            assembly {
                mstore(0x00, b)
                return(0x00, 33)
            }
        } else if (m == Mode.LONG_64) {
            assembly {
                mstore(0x00, b)
                return(0x00, 0x40)
            }
        } else if (m == Mode.RETURN_BOMB) {
            assembly {
                mstore(0x00, b)
                return(0x00, 50000)
            }
        } else if (m == Mode.LOOP) {
            assembly {
                for {} 1 {} {}
            }
        } else {
            // Mode.MAX
            assembly {
                mstore(0x00, not(0))
                return(0x00, 0x20)
            }
        }
    }
}
