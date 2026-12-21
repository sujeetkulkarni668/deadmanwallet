import { expect } from "chai";
import { network } from "hardhat";

describe("DeadMansWallet (Single-Contract Simple Version)", function () {
  async function deploy() {
    const conn = await network.getOrCreate();
    const { ethers, networkHelpers } = conn;
    const [owner, ben1, ben2, ben3, outsider] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory("DeadMansWallet");
    const wallet = await Factory.deploy();
    await wallet.waitForDeployment();
    return { ethers, networkHelpers, wallet, owner, ben1, ben2, ben3, outsider };
  }

  it("runs full lifecycle: create with beneficiaries & ETH, check-in, expire, claim", async function () {
    const { ethers, networkHelpers, wallet, owner, ben1, ben2, outsider } = await deploy();

    // 1. Create vault with 60s interval, 15s warning, 30s grace + 2 beneficiaries (60% / 40%) + 2 ETH
    await wallet.connect(owner).createVault(
      60,
      15,
      30,
      [ben1.address, ben2.address],
      ["Alice", "Bob"],
      [6000, 4000],
      { value: ethers.parseEther("2.0") },
    );
    const vaultId = 1n;

    expect(await wallet.stageOf(vaultId)).to.equal(0n); // ACTIVE
    const benData = await wallet.getBeneficiaries(vaultId);
    expect(benData.names).to.deep.equal(["Alice", "Bob"]);
    expect(await wallet.getVaultsForBeneficiary(ben1.address)).to.deep.equal([1n]);
    expect(await wallet.getVaultsForBeneficiary(ben2.address)).to.deep.equal([1n]);
    expect(await wallet.getVaultsForBeneficiary(outsider.address)).to.deep.equal([]);

    // 2. Advance to WARNING -> GRACE_PERIOD
    await networkHelpers.time.increase(50);
    expect(await wallet.stageOf(vaultId)).to.equal(1n); // WARNING
    await networkHelpers.time.increase(15);
    expect(await wallet.stageOf(vaultId)).to.equal(2n); // GRACE_PERIOD

    // 3. Owner checks in -> back to ACTIVE
    await wallet.connect(owner).checkIn(vaultId);
    expect(await wallet.stageOf(vaultId)).to.equal(0n);

    // 4. Cannot claim before CLAIMABLE
    await expect(wallet.connect(ben1).claim(vaultId)).to.be.revertedWith("Not claimable yet");

    // 5. Advance past interval + grace -> CLAIMABLE
    await networkHelpers.time.increase(95);
    expect(await wallet.stageOf(vaultId)).to.equal(3n); // CLAIMABLE
    expect(await wallet.claimableAmount(vaultId, ben1.address)).to.equal(ethers.parseEther("1.2"));
    expect(await wallet.claimableAmount(vaultId, ben2.address)).to.equal(ethers.parseEther("0.8"));

    // 6. Outsider cannot claim
    await expect(wallet.connect(outsider).claim(vaultId)).to.be.revertedWith("Not a beneficiary");

    // 7. Beneficiary 1 claims 1.2 ETH (auto-finalizes to EXECUTED)
    const b1Before = await ethers.provider.getBalance(ben1.address);
    const tx1 = await wallet.connect(ben1).claim(vaultId);
    const rcpt1 = await tx1.wait();
    const b1After = await ethers.provider.getBalance(ben1.address);
    expect(b1After + rcpt1!.gasUsed * rcpt1!.gasPrice - b1Before).to.equal(ethers.parseEther("1.2"));
    expect(await wallet.stageOf(vaultId)).to.equal(4n); // EXECUTED

    // 8. Beneficiary 2 claims 0.8 ETH; double claim reverts
    await wallet.connect(ben2).claim(vaultId);
    await expect(wallet.connect(ben1).claim(vaultId)).to.be.revertedWith("Already claimed");
  });

  it("enforces owner-only actions, 100% beneficiary sum, and beneficiary updates", async function () {
    const { ethers, wallet, owner, ben1, ben2, ben3, outsider } = await deploy();

    await expect(
      wallet.connect(owner).createVault(60, 15, 30, [ben1.address], ["Alice"], [5000]),
    ).to.be.revertedWith("Total must be 100%");

    await wallet.connect(owner).createVault(60, 15, 30, [ben1.address], ["Alice"], [10000]);
    await wallet.connect(owner).deposit(1n, { value: ethers.parseEther("1.0") });

    await expect(wallet.connect(outsider).withdraw(1n, ethers.parseEther("0.5"))).to.be.revertedWith("Not vault owner");

    await wallet.connect(owner).withdraw(1n, ethers.parseEther("0.4"));
    expect((await wallet.getVault(1n)).ethBalance).to.equal(ethers.parseEther("0.6"));

    // Replace ben1 with ben2 + ben3
    await wallet.connect(owner).setBeneficiaries(1n, [ben2.address, ben3.address], ["Bob", "Charlie"], [5000, 5000]);
    expect(await wallet.getVaultsForBeneficiary(ben1.address)).to.deep.equal([]);
    expect(await wallet.getVaultsForBeneficiary(ben2.address)).to.deep.equal([1n]);
    expect(await wallet.getVaultsForBeneficiary(ben3.address)).to.deep.equal([1n]);
  });
});
