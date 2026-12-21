# Dead Man's Wallet

**A decentralized Ethereum Sepolia digital inheritance protocol built with a single Solidity smart contract (`DeadMansWallet.sol`), React, TypeScript, and MetaMask.**

> *"Your Digital Legacy. Protected Beyond Tomorrow."*

---

## 1. Problem Statement & Solution

### The Problem
Cryptocurrency wallets are secured by private keys that only the owner knows. If an owner passes away or permanently loses access to their wallet without sharing recovery instructions, their digital assets are lost forever. On the other hand, sharing private keys in advance compromises security while the owner is alive.

### The Solution
**Dead Man's Wallet** is a non-custodial, programmable inheritance vault on Ethereum Sepolia:
- **Owner control while active:** The owner creates a vault, assigns beneficiaries (with custom names and percentage shares totaling 100%), deposits ETH, and checks in periodically.
- **Built-in safety buffers:** Missing a check-in does not immediately trigger inheritance. A **Warning** window and a **Grace Period** give the owner time to check in and reset the timer.
- **Direct beneficiary claims:** Only if both the check-in interval and grace period expire without a check-in does the vault become **Claimable**. Any listed beneficiary can then connect their own MetaMask wallet on the **Claim Assets** page and withdraw their exact share in one transaction.
- **No backend custodian:** All rules, timers, balances, and payouts are enforced directly by `DeadMansWallet.sol` on-chain.

---

## 2. System Architecture

```mermaid
flowchart LR
    Owner["Owner (MetaMask)"] -->|"createVault, deposit, withdraw, checkIn"| UI["React + Vite + ethers.js Frontend"]
    Ben["Beneficiary (MetaMask)"] -->|"Claim Assets (/claim)"| UI
    UI -->|"Signed Transactions"| MM["MetaMask Wallet"]
    MM -->|"Sepolia RPC"| Contract["DeadMansWallet.sol (Ethereum Sepolia)"]
    UI -->|"Read Vaults, Balances, Events"| Contract
    UI -->|"Tx & Address Links"| Explorer["Sepolia Etherscan"]
```

---

## 3. Inheritance Lifecycle

```mermaid
flowchart LR
    A["1. ACTIVE"] -->|"Warning window reached"| B["2. WARNING"]
    B -->|"Check-in deadline missed"| C["3. GRACE_PERIOD"]
    C -->|"Grace period expires"| D["4. CLAIMABLE"]
    D -->|"First beneficiary claims"| E["5. EXECUTED"]
    B -.->|"Owner checkIn()"| A
    C -.->|"Owner checkIn()"| A
    D -.->|"Owner checkIn() before 1st claim"| A
```

| Stage | Description | Owner Can Check In? | Beneficiaries Can Claim? |
|---|---|---|---|
| **1. ACTIVE** | Normal operating state; timer is running. | Yes | No |
| **2. WARNING** | Check-in deadline is approaching within the warning window. | Yes | No |
| **3. GRACE_PERIOD** | Check-in deadline passed; final buffer before unlock. | Yes | No |
| **4. CLAIMABLE** | Grace period ended; vault is unlocked for beneficiaries. | Yes (until 1st claim) | Yes |
| **5. EXECUTED** | First claim snapshotted the vault balance; remaining shares stay claimable. | No | Yes |

---

## 4. Ethereum Sepolia Deployment

| Detail | Value |
|---|---|
| **Network** | Ethereum Sepolia Testnet |
| **Chain ID** | `11155111` |
| **Contract (`DeadMansWallet.sol`)** | [`0x6BF8455e4fAb5387b98959A8ab7d5B304Ecd60A4`](https://sepolia.etherscan.io/address/0x6BF8455e4fAb5387b98959A8ab7d5B304Ecd60A4) |
| **Deployment Transaction** | [`0x62fb86753009f65bbd31f7563aced4af6dc6f7a0c266b67d63044386321b63aa`](https://sepolia.etherscan.io/tx/0x62fb86753009f65bbd31f7563aced4af6dc6f7a0c266b67d63044386321b63aa) |
| **Deployment Block** | `12385251` |
| **Solidity Version** | `0.8.24` (compiled with `solc 0.8.34`, EVM target `cancun`) |

---

## 5. Smart Contract Reference (`DeadMansWallet.sol`)

| Function | Caller | Purpose |
|---|---|---|
| `createVault(interval, warning, grace, beneficiaries, names, bps)` | Anyone (`payable`) | Creates a vault with timings, 1–10 named beneficiaries (sum = `10,000` bps = 100%), and optional initial ETH. |
| `deposit(vaultId)` | Anyone (`payable`) | Deposits ETH into an active vault. |
| `withdraw(vaultId, amount)` | Owner only | Withdraws ETH before execution. |
| `setBeneficiaries(vaultId, addrs, names, bps)` | Owner only | Updates beneficiary names, addresses, and shares while `ACTIVE` or `WARNING`. |
| `checkIn(vaultId)` | Owner only | Resets `lastCheckIn` to `block.timestamp` (stops inheritance before execution). |
| `claim(vaultId)` | Listed Beneficiary | Auto-finalizes on the first claim and transfers the caller's exact ETH share. |
| `stageOf(vaultId)` | View | Computes the current `Stage` from `block.timestamp`. |
| `getVault(vaultId)` | View | Returns owner, timings, balance, snapshot, and current stage. |
| `getBeneficiaries(vaultId)` | View | Returns `(addrs, names, shares)` for a vault. |
| `getVaultsOf(owner)` | View | Lists all vault IDs created by an owner. |
| `getVaultsForBeneficiary(beneficiary)` | View | Lists all active vault IDs naming a beneficiary wallet. |
| `claimableAmount(vaultId, beneficiary)` | View | Returns the ETH amount currently claimable by a beneficiary. |

---

## 6. Technology Stack

| Layer | Technologies |
|---|---|
| **Smart Contract** | Solidity `0.8.24`, Hardhat 3, Mocha, Chai, Ethers.js v6 |
| **Frontend** | React 19, TypeScript, Vite, Tailwind CSS, TanStack Query, React Router, Lucide Icons |
| **Wallet & Network** | MetaMask (`window.ethereum`), Ethereum Sepolia (`11155111`) |
| **Testing** | Hardhat Mocha (`2` contract tests), Vitest (`7` test files, `48` unit tests) |

---

## 7. Project Structure

```text
├── contracts/
│   ├── contracts/DeadMansWallet.sol      # Single-contract inheritance protocol
│   ├── deployments/simple-11155111.json  # Sepolia deployment record
│   ├── scripts/deploy-simple.ts          # Sepolia deployment script
│   ├── test/DeadMansWallet.test.ts       # Smart contract lifecycle & security tests
│   └── hardhat.config.ts
├── frontend/
│   ├── src/
│   │   ├── app/                          # Router & providers
│   │   ├── components/                   # AppShell, ConnectButton, StageProgress, UI primitives
│   │   ├── contracts/                    # Sepolia config, ABI, ethers.js contract client
│   │   ├── pages/                        # Landing, Connect, Dashboard, CreateVault, MyVault, ClaimAssets
│   │   ├── utils/                        # Stage logic, formatting, validation, error helpers + tests
│   │   └── wallet/                       # MetaMask WalletContext
│   └── .env.example
├── package.json
└── README.md
```

---

## 8. Installation & Local Setup

### Prerequisites
- Node.js `>= 22.10.0`
- MetaMask browser extension with a Sepolia testnet account and test ETH

### Steps
1. **Clone and install dependencies:**
   ```bash
   git clone https://github.com/sujeetkulkarni668/deadmanwallet.git
   cd deadmanwallet
   npm --prefix contracts install
   npm --prefix frontend install
   ```
2. **Configure frontend environment:**
   Copy `frontend/.env.example` to `frontend/.env` (already pre-configured for the deployed Sepolia contract `0x6BF8455e4fAb5387b98959A8ab7d5B304Ecd60A4`).
3. **Start the frontend:**
   ```bash
   cd frontend
   npm run dev
   ```
   Open **`http://localhost:5173`** in your browser.

---

## 9. How to Test End-to-End (2-Minute Demo)

1. **Connect Owner Wallet (Wallet A):** Open `http://localhost:5173`, connect MetaMask, and ensure you are on **Sepolia Testnet** (use the **Switch to Sepolia** button if prompted).
2. **Create a Test Vault:** Go to **Create vault**, select the **Test** profile (`60s` check-in interval, `15s` warning window, `30s` grace period), add **Wallet B** with a name (e.g. `Alice`), address, and `100%` share, and deposit `0.001` Sepolia ETH.
3. **Monitor Live Countdown:** On the vault page, watch the 5-step progress bar and 1-second countdown timer transition through **Active → Warning → Grace period → Claimable** (~90 seconds total).
4. **Claim as Beneficiary (Wallet B):** Switch MetaMask to **Wallet B**, open **Claim assets** (or the `/claim/:id` link copied from the receipt), and click **Claim ETH**.
5. **Verify on Etherscan:** Click **View claim transaction on Sepolia Etherscan** directly beneath the action to inspect the on-chain payout.

---

## 10. Build & Test Commands

```bash
npm run build           # Compile Solidity contract + TypeScript check & Vite production build
npm run test            # Run Hardhat Mocha contract tests + Frontend Vitest unit tests
npm run deploy:sepolia  # Deploy DeadMansWallet.sol to Sepolia (requires contracts/.env)
```

---

## 11. Security & Honest Limitations

- **Reentrancy protection:** `withdraw()` and `claim()` use a `nonReentrant` guard and follow Checks-Effects-Interactions (updating `ethBalance` and `hasClaimed` before sending ETH).
- **Exact basis-point accounting:** Beneficiary shares must sum to exactly `10,000` bps (100%), and `ethSnapshot` freezes the total balance on the first claim so later claimants receive fair proportions.
- **Owner-only controls:** Only `v.owner` can call `withdraw`, `setBeneficiaries`, and `checkIn`; only listed beneficiaries (`bpsOf[vaultId][msg.sender] > 0`) can call `claim`.
- **Inactivity is not legal proof of death:** Missed check-ins only satisfy the smart contract's configured timers; this is programmable digital succession, not a legally binding will.
- **Key custody:** If the owner or a beneficiary permanently loses their MetaMask private key, the contract cannot recover it.
- **Unaudited testnet software:** Built for Ethereum Sepolia demonstration and not independently audited for mainnet use.
