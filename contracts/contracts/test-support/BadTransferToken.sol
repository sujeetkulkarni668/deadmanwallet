// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

/// @notice TEST-ONLY token whose `transfer` can misbehave on demand. `transferFrom` always works so it can be
///         deposited. Used to prove one token's transfer problems stay isolated to that token's claims.
contract BadTransferToken {
    enum Mode {
        OK,
        RETURN_FALSE,
        REVERT,
        NO_RETURN // like USDT: moves balances and returns no data (SafeERC20 must accept this)
    }

    Mode public mode;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    function setMode(Mode newMode) external {
        mode = newMode;
    }

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        require(allowed >= amount, "allowance");
        allowance[from][msg.sender] = allowed - amount;
        _move(from, to, amount);
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        Mode m = mode;
        if (m == Mode.REVERT) revert("transfer disabled");
        if (m == Mode.RETURN_FALSE) return false;
        _move(msg.sender, to, amount);
        if (m == Mode.NO_RETURN) {
            assembly {
                return(0x00, 0x00)
            }
        }
        return true;
    }

    function _move(address from, address to, uint256 amount) internal {
        require(balanceOf[from] >= amount, "balance");
        balanceOf[from] -= amount;
        balanceOf[to] += amount;
    }
}
