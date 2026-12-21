import { expect } from "chai";
import { network } from "hardhat";

describe("DeadMansWallet (Single-Contract College Version)", function () {
  async function deploy() {
    const conn = await network.getOrCreate();
    const { ethers, networkHelpers } = conn;
    const [owner, ben1, ben2, g1, g2, g3, outsider] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory("DeadMansWallet");
    const wallet = await Factory.deploy();
    await wallet.waitForDeployment();
    return { ethers, networkHelpers, wallet, owner, ben1, ben2, g1, g2, g3, outsider };
  }

  it("runs the full lifecycle: create, deposit, beneficiaries, guardians, vote, finalize, claim", async function () {
    const { ethers, networkHelpers, wallet, owner, ben1, ben2, g1, g2, g3 } = await deploy();

    // 1. Create vault (60s interval, 15s warning, 30s grace, 30s challenge)
    await wallet.connect(owner).createVault(60, 15, 30, 30);
    const vaultId = 1n;

    // 2. Deposit 2 ETH
    await wallet.connect(owner).deposit(vaultId, { value: ethers.parseEther("2.0") });

    // 3. Beneficiaries: 60% / 40%
    await wallet.connect(owner).setBeneficiaries(vaultId, [ben1.address, ben2.address], [6000, 4000]);

    // 4. Guardians: 2 of 3
    await wallet.connect(owner).setGuardians(vaultId, [g1.address, g2.address, g3.address], 2);
    expect(await wallet.stageOf(vaultId)).to.equal(0n); // ACTIVE

    // 5. Advance to WARNING -> GRACE_PERIOD -> GUARDIAN_REVIEW
    await networkHelpers.time.increase(50);
    expect(await wallet.stageOf(vaultId)).to.equal(1n); // WARNING
    await networkHelpers.time.increase(15);
    expect(await wallet.stageOf(vaultId)).to.equal(2n); // GRACE_PERIOD
    await networkHelpers.time.increase(30);
    expect(await wallet.stageOf(vaultId)).to.equal(3n); // GUARDIAN_REVIEW

    // 6. Guardians vote (2 of 3) -> FINAL_CHALLENGE
    await wallet.connect(g1).approve(vaultId);
    await expect(wallet.connect(g1).approve(vaultId)).to.be.revertedWith("Already approved");
    await wallet.connect(g2).approve(vaultId);
    expect(await wallet.stageOf(vaultId)).to.equal(4n); // FINAL_CHALLENGE

    // 7. Owner cancels -> back to ACTIVE
    await wallet.connect(owner).cancelInheritance(vaultId);
    expect(await wallet.stageOf(vaultId)).to.equal(0n);

    // 8. Owner misses again -> Guardian quorum -> Challenge ends -> CLAIMABLE
    await networkHelpers.time.increase(95);
    await wallet.connect(g1).approve(vaultId);
    await wallet.connect(g3).approve(vaultId);
    await networkHelpers.time.increase(35);
    expect(await wallet.stageOf(vaultId)).to.equal(5n); // CLAIMABLE

    // 9. Finalize -> EXECUTED
    await wallet.connect(ben1).finalize(vaultId);
    expect(await wallet.stageOf(vaultId)).to.equal(6n); // EXECUTED

    // 10. Beneficiaries claim 1.2 ETH and 0.8 ETH
    const b1Before = await ethers.provider.getBalance(ben1.address);
    const tx1 = await wallet.connect(ben1).claim(vaultId);
    const rcpt1 = await tx1.wait();
    const b1After = await ethers.provider.getBalance(ben1.address);
    expect(b1After + rcpt1!.gasUsed * rcpt1!.gasPrice - b1Before).to.equal(ethers.parseEther("1.2"));

    await wallet.connect(ben2).claim(vaultId);
    await expect(wallet.connect(ben1).claim(vaultId)).to.be.revertedWith("Already claimed");
  });

  it("enforces owner-only actions, 100% beneficiary sum, and withdrawal rules", async function () {
    const { ethers, wallet, owner, ben1, outsider } = await deploy();
    await wallet.connect(owner).createVault(60, 15, 30, 30);
    await wallet.connect(owner).deposit(1n, { value: ethers.parseEther("1.0") });

    await expect(wallet.connect(outsider).withdraw(1n, ethers.parseEther("0.5"))).to.be.revertedWith("Not vault owner");
    await expect(wallet.connect(owner).setBeneficiaries(1n, [ben1.address], [5000])).to.be.revertedWith("Total must be 100%");

    await wallet.connect(owner).withdraw(1n, ethers.parseEther("0.4"));
    const info = await wallet.getVault(1n);
    expect(info.ethBalance).to.equal(ethers.parseEther("0.6"));
  });
});
