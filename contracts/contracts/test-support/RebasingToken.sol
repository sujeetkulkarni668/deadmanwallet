// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

/// @notice TEST-ONLY minimal share-based rebasing ERC-20. `setIndex` changes every holder's balance without any
///         transfer. A balance-delta check at deposit time cannot detect this behaviour.
contract RebasingToken {
    uint256 private constant ONE = 1e18;

    uint256 public index = ONE;
    uint256 public totalShares;
    mapping(address => uint256) private _shares;
    mapping(address => mapping(address => uint256)) public allowance;

    function balanceOf(address account) public view returns (uint256) {
        return (_shares[account] * index) / ONE;
    }

    function mint(address to, uint256 amount) external {
        uint256 s = (amount * ONE) / index;
        _shares[to] += s;
        totalShares += s;
    }

    /// @notice Rebase: changes the value of every share.
    function setIndex(uint256 newIndex) external {
        index = newIndex;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        _move(msg.sender, to, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        require(allowed >= amount, "allowance");
        allowance[from][msg.sender] = allowed - amount;
        _move(from, to, amount);
        return true;
    }

    function _move(address from, address to, uint256 amount) internal {
        uint256 s = (amount * ONE) / index;
        require(_shares[from] >= s, "balance");
        _shares[from] -= s;
        _shares[to] += s;
    }
}
