// The older registry (on Optimism), tested on a private copy of the live chain.
//
// Hardhat downloads the current state of Optimism into this process. We pick the
// first group in the live registry and act as its controlling account there.
// Nothing is sent to the real network, so that group is not touched.
// It needs the internet, so it is not part of "npm test". Run: npm run test:legacy

import { test, before } from "node:test";
import assert from "node:assert/strict";
import hre from "hardhat";
import { ethers } from "ethers";
import { LEGACY } from "../src/networks.js";
import { readLegacyGroup, controlsLegacyGroup, setLegacyUrl, SealError } from "../src/ers.js";

let CONTROLLER; // found in before(): the account controlling the first group with an https address
const STRANGER = "0x000000000000000000000000000000000000dEaD";
const rpc = (method, params = []) => hre.network.provider.request({ method, params });
const provider = new ethers.BrowserProvider(hre.network.provider, undefined, { cacheTimeout: -1 });
const rejectsWith = (code) => (error) => error instanceof SealError && error.code === code;

async function actAs(address) {
  await rpc("hardhat_impersonateAccount", [address]);
  await rpc("hardhat_setBalance", [address, "0x16345785D8A0000"]);
  return new ethers.JsonRpcSigner(provider, address);
}

before(async () => {
  await rpc("hardhat_reset", [{ forking: { jsonRpcUrl: LEGACY.rpc } }]);
  const table = new ethers.Contract(
    LEGACY.chipTable,
    ["function totalTSMs() view returns (uint256)", "function tsmByIndex(uint256) view returns (address)", "function tsmUri(address) view returns (string)"],
    provider
  );
  const total = Number(await table.totalTSMs());
  for (let index = 0; index < total && !CONTROLLER; index++) {
    const account = await table.tsmByIndex(index);
    if ((await table.tsmUri(account)).startsWith("https://")) CONTROLLER = account;
  }
  assert.ok(CONTROLLER, "no group with an https address found in the live registry");
});

test("the group's account, its address and who controls it are read from the live registry", async () => {
  const group = await readLegacyGroup(provider, LEGACY.chipTable, CONTROLLER);
  assert.equal(group.exists, true);
  assert.match(group.forwardsTo, /^https:\/\//);
  assert.equal(controlsLegacyGroup(group, CONTROLLER), true);
  assert.equal(controlsLegacyGroup(group, CONTROLLER.toLowerCase()), true);
  assert.equal(controlsLegacyGroup(group, STRANGER), false);
  assert.equal(controlsLegacyGroup({ exists: false }, CONTROLLER), false);
  assert.equal((await readLegacyGroup(provider, LEGACY.chipTable, STRANGER)).exists, false);
});

test("an account without a group is refused before any transaction", async () => {
  const stranger = await actAs(STRANGER);
  await assert.rejects(setLegacyUrl({ signer: stranger, chipTableAddress: LEGACY.chipTable, url: "https://example.org/" }), rejectsWith("not-group-owner"));
});

test("the registry itself refuses a stranger", async () => {
  const stranger = await actAs(STRANGER);
  const table = new ethers.Contract(LEGACY.chipTable, ["function tsmSetUri(string uri)"], stranger);
  await assert.rejects(table.tsmSetUri("https://example.org/"), /tsm does not exist/);
});

test("the controlling account changes the address, and can set it back", async () => {
  const controller = await actAs(CONTROLLER);
  const original = (await readLegacyGroup(provider, LEGACY.chipTable, CONTROLLER)).forwardsTo;
  const base = { signer: controller, chipTableAddress: LEGACY.chipTable };

  await assert.rejects(setLegacyUrl({ ...base, url: original }), rejectsWith("same-url"));
  await assert.rejects(setLegacyUrl({ ...base, url: "example.org" }), rejectsWith("bad-url"));

  const changed = await setLegacyUrl({ ...base, url: "https://example.org/new-home" });
  assert.equal(changed.before.forwardsTo, original);
  assert.equal(changed.after.forwardsTo, "https://example.org/new-home");
  console.log("gas to change the group's address:", changed.receipt.gasUsed.toString());

  const back = await setLegacyUrl({ ...base, url: original });
  assert.equal(back.after.forwardsTo, original);
});
