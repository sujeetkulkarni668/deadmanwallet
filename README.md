# Dead Man's Wallet

A simple, single-contract Ethereum Sepolia digital inheritance dApp (`DeadMansWallet.sol`) built with Solidity, Hardhat, React, TypeScript, and MetaMask.

> "Your Digital Legacy. Protected Beyond Tomorrow."

---

## Ethereum Sepolia Deployment

| Detail | Value |
|---|---|
| Network | Ethereum Sepolia |
| Chain ID | `11155111` |
| Contract (`DeadMansWallet.sol`) | [`0xBe8Eeb655892523aA70AC2C3A61D7f7E5B91A455`](https://sepolia.etherscan.io/address/0xBe8Eeb655892523aA70AC2C3A61D7f7E5B91A455) |
| Deployment Transaction | [`0x4ace6caaaee1b6c2cf4a9a83772496b1621d4ff60b7b243838c04247e8922737`](https://sepolia.etherscan.io/tx/0x4ace6caaaee1b6c2cf4a9a83772496b1621d4ff60b7b243838c04247e8922737) |
| Deployment Block | `12384983` |
| Solidity Version | `0.8.24` (compiled with `solc 0.8.34`) |

---

## Project Structure

```text
├── contracts/
│   ├── contracts/DeadMansWallet.sol      # Single inheritance smart contract
│   ├── deployments/simple-11155111.json  # Sepolia deployment record
│   ├── scripts/deploy-simple.ts          # Sepolia deployment script
│   └── test/DeadMansWallet.test.ts       # Smart contract tests
├── frontend/
│   └── src/
│       ├── pages/                        # Landing, Connect, Dashboard, CreateVault, MyVault, ClaimAssets
│       ├── contracts/                    # Sepolia config, ABI, ethers.js client
│       └── wallet/                       # MetaMask WalletContext
├── package.json
└── vercel.json
```

---

## Quick Start (3 Steps)

1. **Install dependencies:**
   ```bash
   npm --prefix contracts install
   npm --prefix frontend install
   ```
2. **Configure environment:**
   Copy `frontend/.env.example` to `frontend/.env` (already pre-configured for Sepolia `0xBe8Eeb655892523aA70AC2C3A61D7f7E5B91A455`).
3. **Run the frontend:**
   ```bash
   cd frontend
   npm run dev
   ```
   Open `http://localhost:5173` and connect MetaMask on **Sepolia**.

---

## How to Test in 2 Minutes

1. Connect **MetaMask (Wallet A)** on **Ethereum Sepolia**.
2. Go to **Create vault**, select the **Test** profile (60s check-in interval, 15s warning, 30s grace), add **Wallet B** as beneficiary (`100%`), and deposit `0.001` Sepolia ETH.
3. Wait ~90 seconds without checking in until the live countdown reaches **Claimable**.
4. Switch MetaMask to **Wallet B**, open **Claim assets** (or open the copied `/claim/:id` link), and click **Claim ETH**.
5. Click the **View on Sepolia Etherscan** link beneath the action to verify the transaction on-chain.

---

## Commands

```bash
npm run build           # Compile contract + build frontend
npm run test            # Run contract Mocha tests + frontend Vitest tests
npm run deploy:sepolia  # Deploy DeadMansWallet.sol to Sepolia (requires contracts/.env)
```
