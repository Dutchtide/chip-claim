// Tests for looking a chip up, claiming it, and choosing where it forwards.
// They run against ARX's real registry contracts on a private in-memory chain
// (see fixture.mjs). The physical chip is replaced by a software key.

import { test, describe, before, beforeEach, after } from "node:test";
import assert from "node:assert/strict";
import { ethers } from "ethers";

import { deployRegistry, provider, rpc, passTime, mineBlocks, softwareChip } from "./fixture.mjs";
import {
  readChip,
  readService,
  isOwner,
  lockStatus,
  canSetForward,
  claimChip,
  setForward,
  createService,
  editServiceUrl,
  serviceIdFromName,
  checkUrl,
  setForwardTypedData,
  claimMessage,
  explain,
  legacyChipId,
  costCheck,
  GAS,
  SealError,
  NEW_LOCK_SECONDS,
} from "../src/ers.js";
import { SERVICES_REGISTRY_ABI, PROJECT_REGISTRAR_ABI } from "../src/abi.js";

const gas = {};
const rejectsWith = (code) => (error) => {
  assert.ok(error instanceof SealError, `expected a SealError, got: ${error?.message}`);
  assert.equal(error.code, code);
  return true;
};

let f; // the deployed registry and its cast of accounts
let snapshot;

before(async () => {
  f = await deployRegistry({ lockinSeconds: 1000, blockWindow: 256 });
});
beforeEach(async () => {
  snapshot = await rpc("evm_snapshot");
});
// node:test has no afterEach ordering guarantees we need beyond this
import { afterEach } from "node:test";
afterEach(async () => {
  await rpc("evm_revert", [snapshot]);
  f.chip.taps = 0;
});

after(() => {
  console.log("\nGas used per step (units of gas, measured on the private test chain):");
  for (const [step, used] of Object.entries(gas)) console.log(`  ${step}: ${used}`);
});

describe("looking a chip up", () => {
  test("a chip that is not in the registry is reported as not enrolled", async () => {
    const state = await readChip(provider, f.net, ethers.Wallet.createRandom().address);
    assert.equal(state.enrolled, false);
  });

  test("an enrolled chip shows its owner, where it forwards, and its lock-in end", async () => {
    const state = await readChip(provider, f.net, f.chip.address);
    assert.equal(state.enrolled, true);
    assert.equal(state.owner, f.maker.address);
    assert.equal(state.forwardsTo, f.makerUrl);
    assert.equal(state.service.name, "maker-site");
    assert.equal(state.service.owner, f.maker.address);
    assert.equal(state.lockedUntil, f.projectCreated + f.lockinSeconds);
    assert.equal(state.claimSupported, true);
    assert.equal(state.transferWindow, 256);
    assert.equal(state.makerAccount, f.maker.address);
    assert.equal(state.standardServicesRegistry, true);
  });

  test("it accepts the chip id in lower case", async () => {
    const state = await readChip(provider, f.net, f.chip.address.toLowerCase());
    assert.equal(state.owner, f.maker.address);
  });

  test("the lock-in a maker asks for is capped by the registry's maximum", async () => {
    const capped = await deployRegistry({ lockinSeconds: 5000, maxLockinSeconds: 100 });
    const state = await readChip(provider, capped.net, capped.chip.address);
    assert.equal(state.lockedUntil, capped.projectCreated + 100);
  });
});

describe("the two rules: ownership and lock-in", () => {
  const state = { enrolled: true, owner: "0x00000000000000000000000000000000000000AA", lockedUntil: 1000, serviceId: "0x01", chainTime: 500 };
  const target = { exists: true, serviceId: "0x02" };

  test("only the registry's owner counts as owner, whatever the letter case", () => {
    assert.equal(isOwner(state, "0x00000000000000000000000000000000000000aa"), true);
    assert.equal(isOwner(state, "0x00000000000000000000000000000000000000BB"), false);
    assert.equal(isOwner(state, undefined), false);
    assert.equal(isOwner({ enrolled: false }, state.owner), false);
  });

  test("the lock holds up to and including its end second, and is over the second after", () => {
    assert.equal(lockStatus(state, 999).locked, true);
    assert.equal(lockStatus(state, 1000).locked, true);
    assert.equal(lockStatus(state, 1001).locked, false);
    assert.equal(lockStatus(state, 999).endsAt, 1000);
    assert.equal(lockStatus(state, 999).endsDate.getTime(), 1000 * 1000);
  });

  test("a change is refused for a non-owner, and for the owner while locked", () => {
    assert.deepEqual(canSetForward(state, "0x00000000000000000000000000000000000000BB", target, 2000), { ok: false, code: "not-owner" });
    const locked = canSetForward(state, state.owner, target, 1000);
    assert.equal(locked.ok, false);
    assert.equal(locked.code, "locked");
    assert.equal(locked.endsDate.getTime(), 1000 * 1000);
    assert.deepEqual(canSetForward(state, state.owner, target, 1001), { ok: true });
  });

  test("a change is refused when the service is missing or already the current one", () => {
    assert.equal(canSetForward(state, state.owner, { exists: false }, 2000).code, "no-service");
    assert.equal(canSetForward(state, state.owner, { exists: true, serviceId: "0x01" }, 2000).code, "same-service");
    assert.equal(canSetForward({ enrolled: false }, state.owner, target, 2000).code, "not-enrolled");
  });
});

describe("claiming a chip", () => {
  test("whoever holds the chip becomes its owner with one tap", async () => {
    const result = await claimChip({ signer: f.holder, net: f.net, chipId: f.chip.address, chip: f.chip });
    assert.equal(result.state.owner, f.holder.address);
    assert.equal(f.chip.taps, 1);
    gas["claim the chip"] = result.receipt.gasUsed;
  });

  test("the account that already owns the chip is told so, with no tap", async () => {
    await assert.rejects(claimChip({ signer: f.maker, net: f.net, chipId: f.chip.address, chip: f.chip }), rejectsWith("already-owner"));
    assert.equal(f.chip.taps, 0);
  });

  test("a different chip cannot be used to claim this one", async () => {
    await assert.rejects(
      claimChip({ signer: f.stranger, net: f.net, chipId: f.chip.address, chip: softwareChip() }),
      rejectsWith("wrong-chip")
    );
    assert.equal((await readChip(provider, f.net, f.chip.address)).owner, f.maker.address);
  });

  test("a chip that is not enrolled cannot be claimed", async () => {
    const loose = softwareChip();
    await assert.rejects(claimChip({ signer: f.holder, net: f.net, chipId: loose.address, chip: loose }), rejectsWith("not-enrolled"));
  });

  test("the registry itself refuses a tap that was made for another account", async () => {
    const block = await provider.getBlock((await provider.getBlockNumber()) - 1);
    const forHolder = await f.chip.signMessage(claimMessage(f.holder.address, block.hash));
    const registrar = new ethers.Contract(await f.projectRegistrar.getAddress(), PROJECT_REGISTRAR_ABI, f.stranger);
    await assert.rejects(
      registrar.transferToken(f.stranger.address, f.chip.address, forHolder, block.number, false, "0x"),
      /Invalid signature/
    );
  });

  test("a tap that is too old is refused, and explained in plain words", async () => {
    const slowChip = {
      async signMessage(hex) {
        const signature = await f.chip.signMessage(hex);
        await mineBlocks(300); // more than the 256-block window
        return signature;
      },
    };
    const error = await claimChip({ signer: f.holder, net: f.net, chipId: f.chip.address, chip: slowChip }).catch((e) => e);
    assert.match(explain(error), /Too much time passed/);
    assert.equal((await readChip(provider, f.net, f.chip.address)).owner, f.maker.address);
  });

  test("the maker can switch claiming off, and then the holder is refused", async () => {
    // An address with no contract behind it makes every transfer fail.
    await (await f.projectRegistrar.connect(f.maker).setTransferPolicy(f.stranger.address)).wait();
    await assert.rejects(claimChip({ signer: f.holder, net: f.net, chipId: f.chip.address, chip: f.chip }));
    assert.equal((await readChip(provider, f.net, f.chip.address)).owner, f.maker.address);
  });
});

describe("choosing where the chip forwards", () => {
  const NEW_URL = "https://holder.example/my-work";

  async function holderClaimsAndCreatesService() {
    await claimChip({ signer: f.holder, net: f.net, chipId: f.chip.address, chip: f.chip });
    const created = await createService(f.holder, f.net.servicesRegistry, "holder-site", NEW_URL);
    gas["create a forwarding setting"] ??= created.receipt.gasUsed;
    f.chip.taps = 0;
    return created.serviceId;
  }

  test("an account that does not own the chip is refused, with no tap", async () => {
    await passTime(2000);
    const created = await createService(f.stranger, f.net.servicesRegistry, "stranger-site", NEW_URL);
    await assert.rejects(
      setForward({ signer: f.stranger, net: f.net, chipId: f.chip.address, serviceId: created.serviceId, chip: f.chip }),
      rejectsWith("not-owner")
    );
    assert.equal(f.chip.taps, 0);
    assert.equal((await readChip(provider, f.net, f.chip.address)).forwardsTo, f.makerUrl);
  });

  test("the owner is refused while the lock-in runs, and is told the end date", async () => {
    const serviceId = await holderClaimsAndCreatesService();
    const error = await setForward({ signer: f.holder, net: f.net, chipId: f.chip.address, serviceId, chip: f.chip }).catch((e) => e);
    assert.equal(error.code, "locked");
    const ends = new Date((f.projectCreated + f.lockinSeconds) * 1000).toUTCString();
    assert.ok(error.message.includes(ends), error.message);
    assert.equal(f.chip.taps, 0);
    assert.equal((await readChip(provider, f.net, f.chip.address)).forwardsTo, f.makerUrl);
  });

  test("once the lock-in is over, the owner changes the forwarding with one tap", async () => {
    const serviceId = await holderClaimsAndCreatesService();
    await passTime(f.lockinSeconds + 1);
    const result = await setForward({ signer: f.holder, net: f.net, chipId: f.chip.address, serviceId, chip: f.chip });
    assert.equal(f.chip.taps, 1);
    assert.equal(result.state.forwardsTo, NEW_URL);
    assert.equal(result.state.service.owner, f.holder.address);
    gas["point the chip at it"] = result.receipt.gasUsed;

    // The registry demands a fresh lock; we ask for the shortest practical one.
    const minedAt = (await provider.getBlock(result.receipt.blockNumber)).timestamp;
    assert.ok(result.state.lockedUntil > minedAt);
    assert.ok(result.state.lockedUntil <= minedAt + NEW_LOCK_SECONDS);
  });

  test("the previous owner can no longer change the forwarding after a claim", async () => {
    await holderClaimsAndCreatesService();
    await passTime(f.lockinSeconds + 1);
    const makers = await createService(f.maker, f.net.servicesRegistry, "maker-second", "https://maker.test/second");
    await assert.rejects(
      setForward({ signer: f.maker, net: f.net, chipId: f.chip.address, serviceId: makers.serviceId, chip: f.chip }),
      rejectsWith("not-owner")
    );
  });

  test("the registry itself enforces both rules, so this tool cannot be used to get round them", async () => {
    const serviceId = await holderClaimsAndCreatesService();
    const services = new ethers.Contract(f.net.servicesRegistry, SERVICES_REGISTRY_ABI, provider);
    const { chainId } = await provider.getNetwork();
    const attempt = async (signer) => {
      const block = await provider.getBlock("latest");
      const lock = block.timestamp + 3600;
      const typed = setForwardTypedData(chainId, f.net.servicesRegistry, serviceId, lock, block.number);
      const signature = await f.chip.signTypedData(typed);
      return services.connect(signer).setNewPrimaryService(f.chip.address, serviceId, lock, block.number, signature);
    };
    await assert.rejects(attempt(f.holder), /Timelock has not expired/);
    await passTime(f.lockinSeconds + 1);
    await assert.rejects(attempt(f.stranger), /Caller must be chip owner/);
    await (await attempt(f.holder)).wait(); // and the rightful owner gets through
  });

  test("a signature from a different chip is caught before any transaction", async () => {
    const serviceId = await holderClaimsAndCreatesService();
    await passTime(f.lockinSeconds + 1);
    await assert.rejects(
      setForward({ signer: f.holder, net: f.net, chipId: f.chip.address, serviceId, chip: softwareChip() }),
      rejectsWith("wrong-chip")
    );
    assert.equal((await readChip(provider, f.net, f.chip.address)).forwardsTo, f.makerUrl);
  });

  test("pointing at a service that does not exist, or at the current one, is refused", async () => {
    await holderClaimsAndCreatesService();
    await passTime(f.lockinSeconds + 1);
    const base = { signer: f.holder, net: f.net, chipId: f.chip.address, chip: f.chip };
    await assert.rejects(setForward({ ...base, serviceId: serviceIdFromName("nobody-made-this") }), rejectsWith("no-service"));
    await assert.rejects(setForward({ ...base, serviceId: f.makerServiceId }), rejectsWith("same-service"));
    assert.equal(f.chip.taps, 0);
  });

  test("after a change, the new short lock applies to the next change too", async () => {
    const serviceId = await holderClaimsAndCreatesService();
    await passTime(f.lockinSeconds + 1);
    const base = { signer: f.holder, net: f.net, chipId: f.chip.address, chip: f.chip };
    await setForward({ ...base, serviceId });
    await assert.rejects(setForward({ ...base, serviceId: f.makerServiceId }), rejectsWith("locked"));
    await passTime(NEW_LOCK_SECONDS + 1);
    const back = await setForward({ ...base, serviceId: f.makerServiceId });
    assert.equal(back.state.forwardsTo, f.makerUrl);
  });

  test("what the chip signs survives the trip to a phone as JSON", async () => {
    const typed = setForwardTypedData(8453n, f.net.servicesRegistry, f.makerServiceId, 1900000000, 123456);
    const viaPhone = JSON.parse(JSON.stringify(typed));
    assert.equal(
      ethers.TypedDataEncoder.hash(viaPhone.domain, viaPhone.types, viaPhone.value),
      ethers.TypedDataEncoder.hash(typed.domain, typed.types, typed.value)
    );
  });
});

describe("services: named forwarding settings", () => {
  test("a new service is owned by its creator and holds the address", async () => {
    const created = await createService(f.holder, f.net.servicesRegistry, "my-studio", "https://example.org/studio");
    const service = await readService(provider, f.net.servicesRegistry, created.serviceId);
    assert.deepEqual(
      { exists: service.exists, name: service.name, owner: service.owner, url: service.url, appendId: service.appendId },
      { exists: true, name: "my-studio", owner: f.holder.address, url: "https://example.org/studio", appendId: false }
    );
  });

  test("a name that is taken, a name that is too long and a bad address are refused before any transaction", async () => {
    const sr = f.net.servicesRegistry;
    await assert.rejects(createService(f.holder, sr, "maker-site", "https://example.org/"), rejectsWith("name-taken"));
    await assert.rejects(createService(f.holder, sr, "x".repeat(32), "https://example.org/"), rejectsWith("bad-name"));
    await assert.rejects(createService(f.holder, sr, "  ", "https://example.org/"), rejectsWith("bad-name"));
    await assert.rejects(createService(f.holder, sr, "ok-name", "example.org"), rejectsWith("bad-url"));
    await assert.rejects(createService(f.holder, sr, "ok-name", "http://example.org"), rejectsWith("bad-url"));
    await assert.rejects(createService(f.holder, sr, "ok-name", "javascript:alert(1)"), rejectsWith("bad-url"));
    assert.equal(checkUrl(" https://example.org/a?b=c "), "https://example.org/a?b=c");
  });

  test("with 'add the chip id' on, the chip's id is added to the end of the address", async () => {
    const created = await createService(f.maker, f.net.servicesRegistry, "per-chip", "https://example.org/c/", true);
    await passTime(f.lockinSeconds + 1);
    const result = await setForward({ signer: f.maker, net: f.net, chipId: f.chip.address, serviceId: created.serviceId, chip: f.chip });
    assert.equal(result.state.forwardsTo, "https://example.org/c/" + f.chip.address.toLowerCase());
  });

  test("the service's owner can change its address at once, even while the chip is locked, with no tap", async () => {
    const before = await readChip(provider, f.net, f.chip.address);
    assert.equal(lockStatus(before).locked, true);
    const edited = await editServiceUrl(f.maker, f.net.servicesRegistry, f.makerServiceId, "https://maker.test/moved");
    gas["change the address of your own setting"] = edited.receipt.gasUsed;
    assert.equal((await readChip(provider, f.net, f.chip.address)).forwardsTo, "https://maker.test/moved");
    assert.equal(f.chip.taps, 0);
  });

  test("nobody else can change a service's address, not even the chip's owner", async () => {
    await claimChip({ signer: f.holder, net: f.net, chipId: f.chip.address, chip: f.chip });
    await assert.rejects(
      editServiceUrl(f.holder, f.net.servicesRegistry, f.makerServiceId, "https://holder.example/"),
      rejectsWith("not-service-owner")
    );
    assert.equal((await readChip(provider, f.net, f.chip.address)).forwardsTo, f.makerUrl);
  });
});

describe("plain-words explanations", () => {
  test("a cancelled wallet prompt and registry refusals read as plain sentences", () => {
    assert.match(explain({ code: "ACTION_REJECTED", message: "user rejected action" }), /You cancelled/);
    assert.match(explain(new Error('execution reverted: "Timelock has not expired"')), /still locked/);
    assert.match(explain(new Error("execution reverted: Caller must be chip owner")), /does not own the chip/);
    assert.equal(explain(new SealError("x", "Plain text.")), "Plain text.");
    assert.match(explain(Object.assign(new Error("The operation either timed out or was not allowed."), { name: "NotAllowedError" })), /chip was not read/);
    assert.match(explain(Object.assign(new Error("x"), { name: "NFCAbortedError" })), /chip was not read/);
  });
});

describe("ARX's older registry", () => {
  test("a chip's older-registry name is the full fingerprint whose last 20 bytes are its chip id", () => {
    const wallet = ethers.Wallet.createRandom();
    const uncompressed = wallet.signingKey.publicKey; // 0x04…
    const id = legacyChipId(uncompressed.slice(2)); // chips report it without 0x
    assert.equal(id.length, 66);
    assert.equal(ethers.getAddress("0x" + id.slice(-40)), wallet.address);
    assert.equal(legacyChipId(wallet.signingKey.compressedPublicKey), id);
  });
});

describe("can the wallet pay", () => {
  test("a funded account has enough, an empty one does not, and the cost follows the gas asked for", async () => {
    const funded = await costCheck(provider, f.holder.address, GAS.claim);
    assert.equal(funded.enough, true);
    assert.ok(funded.balance > 0n && funded.cost > 0n);

    const empty = await costCheck(provider, ethers.Wallet.createRandom().address, GAS.claim);
    assert.equal(empty.balance, 0n);
    assert.equal(empty.enough, false);

    const twice = await costCheck(provider, f.holder.address, GAS.claim * 2);
    assert.equal(twice.cost, funded.cost * 2n);
  });

  test("an account holding less than twice the cost is told it is not enough", async () => {
    const poor = ethers.Wallet.createRandom().address;
    const { cost } = await costCheck(provider, poor, GAS.claim);
    await rpc("hardhat_setBalance", [poor, "0x" + (cost * 2n - 1n).toString(16)]);
    assert.equal((await costCheck(provider, poor, GAS.claim)).enough, false);
    await rpc("hardhat_setBalance", [poor, "0x" + (cost * 2n).toString(16)]);
    assert.equal((await costCheck(provider, poor, GAS.claim)).enough, true);
  });
});
