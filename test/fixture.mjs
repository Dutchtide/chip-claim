// Builds a private copy of ARX's registry inside the test process.
//
// These are ARX's real contracts, taken unmodified from their published npm
// package @arx-research/ers-contracts@2.1.2 (the same compiled code their
// deployment records show on Base and Sepolia). Nothing here is a mock, and
// nothing leaves this computer. The deploy order follows ARX's own
// ERSFixture.initializeProtocol and their PBTSimpleProjectRegistrar test.

import { createRequire } from "node:module";
import hre from "hardhat";
import { ethers } from "ethers";

const require = createRequire(import.meta.url);
const artifact = (path) => require(`@arx-research/ers-contracts/artifacts/contracts/${path}.json`);

const ARTIFACTS = {
  ManufacturerRegistry: artifact("ManufacturerRegistry.sol/ManufacturerRegistry"),
  EnrollmentSECP256k1Model: artifact("auth-models/enrollment/EnrollmentSECP256k1Model.sol/EnrollmentSECP256k1Model"),
  ChipRegistry: artifact("ChipRegistry.sol/ChipRegistry"),
  DeveloperRegistry: artifact("DeveloperRegistry.sol/DeveloperRegistry"),
  ERSRegistry: artifact("ERSRegistry.sol/ERSRegistry"),
  ServicesRegistry: artifact("ServicesRegistry.sol/ServicesRegistry"),
  DeveloperRegistrar: artifact("DeveloperRegistrar.sol/DeveloperRegistrar"),
  DeveloperRegistrarFactory: artifact("DeveloperRegistrarFactory.sol/DeveloperRegistrarFactory"),
  OpenTransferPolicy: artifact("token/transfer-policies/OpenTransferPolicy.sol/OpenTransferPolicy"),
  PBTSimpleProjectRegistrar: artifact("project-registrars/PBTSimpleProjectRegistrar.sol/PBTSimpleProjectRegistrar"),
};

const labelHash = (text) => ethers.keccak256(ethers.toUtf8Bytes(text));

// cacheTimeout -1: never reuse an earlier answer. The tests rewind and fast-forward
// the chain, so a quarter-second-old "latest block" would be wrong here.
export const provider = new ethers.BrowserProvider(hre.network.provider, undefined, { cacheTimeout: -1 });

export const rpc = (method, params = []) => hre.network.provider.request({ method, params });

/** Move the test chain's clock forward. */
export async function passTime(seconds) {
  await rpc("evm_increaseTime", [seconds]);
  await rpc("evm_mine");
}

/** Mine empty blocks. */
export async function mineBlocks(count) {
  await rpc("hardhat_mine", ["0x" + count.toString(16)]);
}

/** A software stand-in for the physical chip: same two signing abilities. */
export function softwareChip(wallet = ethers.Wallet.createRandom()) {
  return {
    wallet,
    address: wallet.address,
    taps: 0,
    async signMessage(hex) {
      this.taps++;
      return wallet.signMessage(ethers.getBytes(hex));
    },
    async signTypedData(typed) {
      this.taps++;
      return wallet.signTypedData(typed.domain, typed.types, typed.value);
    },
  };
}

async function deploy(name, signer, args = []) {
  const { abi, bytecode } = ARTIFACTS[name];
  const contract = await new ethers.ContractFactory(abi, bytecode, signer).deploy(...args);
  await contract.waitForDeployment();
  return contract;
}

/**
 * Deploy the whole registry and enroll one chip the way a maker would.
 *
 * lockinSeconds: how long the maker locks forwarding, counted from the moment
 *                the maker's project is created (as on the real registry).
 * blockWindow:   how many blocks a chip signature stays valid (Base: 256, Sepolia: 5).
 */
export async function deployRegistry({ lockinSeconds = 1000, maxLockinSeconds = 315360000, blockWindow = 256, chipWallet } = {}) {
  const [governance, manufacturer, maker, holder, stranger] = await Promise.all(
    [0, 1, 2, 3, 4].map((i) => provider.getSigner(i))
  );
  const { chainId } = await provider.getNetwork();

  // Manufacturer side
  const manufacturerRegistry = await deploy("ManufacturerRegistry", governance, [governance.address]);
  const manufacturerId = ethers.encodeBytes32String("testManufacturer");
  await (await manufacturerRegistry.addManufacturer(manufacturerId, manufacturer.address)).wait();
  const enrollmentModel = await deploy("EnrollmentSECP256k1Model", governance);
  await (
    await manufacturerRegistry
      .connect(manufacturer)
      .addChipEnrollment(
        manufacturerId,
        manufacturer.address,
        stranger.address, // chip auth model: unused by the functions under test
        await enrollmentModel.getAddress(),
        "ipfs://test",
        "https://bootloader.test",
        "HaLo test"
      )
  ).wait();
  const enrollmentId = ethers.keccak256(ethers.solidityPacked(["bytes32", "uint256"], [manufacturerId, 0]));

  // Core registry
  const chipRegistry = await deploy("ChipRegistry", governance, [
    await manufacturerRegistry.getAddress(),
    maxLockinSeconds,
    governance.address,
  ]);
  const developerRegistry = await deploy("DeveloperRegistry", governance, [governance.address]);
  const ersRegistry = await deploy("ERSRegistry", governance, [
    await chipRegistry.getAddress(),
    await developerRegistry.getAddress(),
  ]);
  const servicesRegistry = await deploy("ServicesRegistry", governance, [await chipRegistry.getAddress(), blockWindow]);
  const registrarImpl = await deploy("DeveloperRegistrar", governance, [
    await chipRegistry.getAddress(),
    await ersRegistry.getAddress(),
    await developerRegistry.getAddress(),
    await servicesRegistry.getAddress(),
  ]);
  const registrarFactory = await deploy("DeveloperRegistrarFactory", governance, [
    await registrarImpl.getAddress(),
    await developerRegistry.getAddress(),
  ]);
  await (
    await developerRegistry.initialize(await ersRegistry.getAddress(), [await registrarFactory.getAddress()], governance.address)
  ).wait();
  await (await chipRegistry.initialize(await ersRegistry.getAddress(), await developerRegistry.getAddress())).wait();
  await (
    await ersRegistry.createSubnodeRecord(
      ethers.ZeroHash,
      labelHash("ers"),
      await developerRegistry.getAddress(),
      await developerRegistry.getAddress()
    )
  ).wait();

  // The maker: gets a name, a registrar, a project, and a first service
  await (await developerRegistry.addAllowedDeveloper(maker.address, labelHash("maker"))).wait();
  const makerRegistrarAddress = await developerRegistry
    .connect(maker)
    .createNewDeveloperRegistrar.staticCall(await registrarFactory.getAddress());
  await (await developerRegistry.connect(maker).createNewDeveloperRegistrar(await registrarFactory.getAddress())).wait();
  const makerRegistrar = new ethers.Contract(makerRegistrarAddress, ARTIFACTS.DeveloperRegistrar.abi, maker);

  const transferPolicy = await deploy("OpenTransferPolicy", governance);
  const projectRegistrar = await deploy("PBTSimpleProjectRegistrar", maker, [
    await chipRegistry.getAddress(),
    await ersRegistry.getAddress(),
    makerRegistrarAddress,
    "Test chips",
    "CHIP",
    "https://maker.test/token/",
    blockWindow,
    await transferPolicy.getAddress(),
  ]);

  const makerServiceId = ethers.encodeBytes32String("maker-site");
  const makerUrl = "https://maker.test/";
  await (
    await servicesRegistry.connect(maker).createService(makerServiceId, [
      {
        recordType: ethers.encodeBytes32String("contentApp"),
        content: ethers.hexlify(ethers.toUtf8Bytes(makerUrl)),
        appendId: false,
      },
    ])
  ).wait();

  await (
    await makerRegistrar.addProject(await projectRegistrar.getAddress(), labelHash("chips"), makerServiceId, lockinSeconds)
  ).wait();
  const projectCreated = (await provider.getBlock("latest")).timestamp;

  const net = {
    key: "test",
    chainId: Number(chainId),
    chipRegistry: await chipRegistry.getAddress(),
    servicesRegistry: await servicesRegistry.getAddress(),
    ersRegistry: await ersRegistry.getAddress(),
  };

  /** Enroll a chip, owned by the maker at first (ARX's default). */
  async function enrollChip(chip = softwareChip()) {
    const domain = (verifyingContract) => ({ name: "ERS", version: "2.0.0", chainId, verifyingContract });
    const manufacturerCertificate = await manufacturer.signTypedData(
      domain(await enrollmentModel.getAddress()),
      { ManufacturerCertificate: [{ name: "chipId", type: "address" }] },
      { chipId: chip.address }
    );
    const custodyProof = await chip.wallet.signTypedData(
      domain(net.chipRegistry),
      { DeveloperCustodyProof: [{ name: "developerRegistrar", type: "address" }] },
      { developerRegistrar: makerRegistrarAddress }
    );
    await (
      await projectRegistrar.addChips([
        {
          chipId: chip.address,
          chipOwner: maker.address,
          nameHash: labelHash(chip.address.toLowerCase()),
          manufacturerValidation: { enrollmentId, manufacturerCertificate, payload: "0x" },
          custodyProof,
        },
      ])
    ).wait();
    return chip;
  }

  const chip = await enrollChip(softwareChip(chipWallet));

  return {
    net,
    chip,
    enrollChip,
    governance,
    maker,
    holder,
    stranger,
    servicesRegistry,
    projectRegistrar,
    transferPolicy,
    makerServiceId,
    makerUrl,
    projectCreated,
    lockinSeconds,
  };
}
