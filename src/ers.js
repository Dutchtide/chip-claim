// Everything this tool knows about ARX's registry (ERS): look a chip up,
// claim it, and choose where it forwards.
//
// Nothing here touches the phone's NFC or the page. A "chip" is any object with
//   signMessage(hexBytes)  -> 65-byte signature (the chip signs "personal message" style)
//   signTypedData(typed)   -> 65-byte signature (the chip signs structured data)
// so the tests can stand in a software key for the physical chip.

import { ethers } from "ethers";
import {
  CHIP_REGISTRY_ABI,
  ERS_REGISTRY_ABI,
  SERVICES_REGISTRY_ABI,
  PROJECT_REGISTRAR_ABI,
  LEGACY_CHIP_TABLE_ABI,
} from "./abi.js";

// ARX's scripts store the forwarding address under this record name
// (ers-scripts utils/constants.ts, CONTENT_APP_RECORD_TYPE).
export const CONTENT_APP = ethers.encodeBytes32String("contentApp");

// The registry forces every change of forwarding to carry a new lock ("you
// cannot switch again before this time"), and it must lie in the future.
// We always ask for the shortest practical one.
export const NEW_LOCK_SECONDS = 30 * 60;

const ZERO = ethers.ZeroAddress;
const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

export class SealError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/* ---------- reading ---------- */

function decodeText(hex) {
  try {
    return ethers.toUtf8String(hex);
  } catch {
    return null;
  }
}

function decodeName(bytes32) {
  try {
    return ethers.decodeBytes32String(bytes32);
  } catch {
    return null;
  }
}

async function optional(promise) {
  try {
    return await promise;
  } catch {
    return null;
  }
}

/**
 * Read one service ("a forwarding setting with a name").
 */
export async function readService(provider, servicesRegistryAddress, serviceId) {
  const services = new ethers.Contract(servicesRegistryAddress, SERVICES_REGISTRY_ABI, provider);
  const info = await services.getServiceInfo(serviceId);
  if (same(info.owner, ZERO)) return { exists: false, serviceId };
  const record = await services.serviceRecords(serviceId, CONTENT_APP);
  return {
    exists: true,
    serviceId,
    name: decodeName(serviceId),
    owner: info.owner,
    hasUrl: record.enabled,
    url: record.enabled ? decodeText(record.content) : null,
    appendId: record.enabled ? record.appendId : false,
  };
}

/**
 * Read everything the registry says about a chip.
 * `net` is one entry of NETWORKS (or the same shape, for tests).
 */
export async function readChip(provider, net, chipId) {
  chipId = ethers.getAddress(chipId);
  const chipRegistry = new ethers.Contract(net.chipRegistry, CHIP_REGISTRY_ABI, provider);

  const enrollment = await chipRegistry.chipEnrollments(chipId);
  if (!enrollment.chipEnrolled) {
    return { chipId, enrolled: false };
  }

  const [owner, node, block] = await Promise.all([
    chipRegistry.ownerOf(chipId),
    chipRegistry.node(chipId),
    provider.getBlock("latest"),
  ]);

  // The chip's own record names the services contract that holds its
  // forwarding. Normally that is the standard one; we follow the record.
  const ers = new ethers.Contract(net.ersRegistry, ERS_REGISTRY_ABI, provider);
  const servicesRegistry = await ers.getResolver(node);
  const services = new ethers.Contract(servicesRegistry, SERVICES_REGISTRY_ABI, provider);

  const chipServices = await services.chipServices(chipId);
  const service = await readService(provider, servicesRegistry, chipServices.primaryService);
  const records = await services.getServiceContent(chipId, chipServices.primaryService);
  const contentRecord = records.find((r) => r.recordType === CONTENT_APP);

  const registrar = new ethers.Contract(enrollment.projectRegistrar, PROJECT_REGISTRAR_ABI, provider);
  const [transferWindow, transferPolicy, makerAccount, changeWindow] = await Promise.all([
    optional(registrar.maxBlockWindow()),
    optional(registrar.transferPolicy()),
    optional(registrar.owner()),
    services.maxBlockWindow(),
  ]);

  return {
    chipId,
    enrolled: true,
    owner,
    projectRegistrar: enrollment.projectRegistrar,
    servicesRegistry,
    standardServicesRegistry: same(servicesRegistry, net.servicesRegistry),
    // forwarding
    serviceId: chipServices.primaryService,
    service,
    forwardsTo: contentRecord ? decodeText(contentRecord.content) : null,
    // lock-in: unix time (seconds) up to and including which forwarding cannot be switched
    lockedUntil: Number(chipServices.serviceTimelock),
    // claiming
    claimSupported: transferWindow !== null && transferPolicy !== null,
    transferWindow: transferWindow === null ? null : Number(transferWindow),
    transferPolicy,
    makerAccount,
    changeWindow: Number(changeWindow),
    // the network's own clock, so a wrong phone clock cannot mislead us
    chainTime: block.timestamp,
    chainBlock: block.number,
  };
}

/* ---------- ARX's older registry (read only) ---------- */

/**
 * The older registry names a chip by the full fingerprint of its public key,
 * not by the shorter chip id. (The chip id is the last 20 bytes of the same
 * fingerprint.) Source: ers-director javascript/helpers/parseKeys.js.
 */
export function legacyChipId(publicKeyHex) {
  const full = ethers.SigningKey.computePublicKey("0x" + String(publicKeyHex).replace(/^0x/, ""), false);
  return ethers.keccak256("0x" + full.slice(4));
}

/**
 * Is the chip in ARX's older registry, and where does it forward from there?
 * Needs the chip's public key, which only a scan gives.
 */
export async function readLegacy(provider, chipTableAddress, publicKeyHex) {
  const table = new ethers.Contract(chipTableAddress, LEGACY_CHIP_TABLE_ABI, provider);
  const id = legacyChipId(publicKeyHex);
  if (!(await table.chipExists(id))) return { exists: false };
  const [forwardsTo, controller] = await Promise.all([table.chipUri(id), table.chipTSM(id)]);
  return { exists: true, forwardsTo, controller };
}

/**
 * Does this account control a group in the older registry, and where does
 * that group forward? Needs no chip.
 */
export async function readLegacyGroup(provider, chipTableAddress, account) {
  const table = new ethers.Contract(chipTableAddress, LEGACY_CHIP_TABLE_ABI, provider);
  let forwardsTo;
  try {
    forwardsTo = await table.tsmUri(account);
  } catch (error) {
    // The registry answers "tsm does not exist" for an account with no group.
    if (String(error?.reason ?? error?.message).includes("tsm does not exist")) return { exists: false };
    throw error;
  }
  return forwardsTo ? { exists: true, forwardsTo, controller: ethers.getAddress(account) } : { exists: false };
}

/** Only the group's own account may change the group's address. */
export function controlsLegacyGroup(legacy, account) {
  return !!legacy?.exists && same(legacy.controller, account);
}

/**
 * Change the one web address that EVERY chip in the signer's group opens.
 * One transaction on Optimism, no chip tap. There is no lock-in here and no
 * undo other than setting the old address again.
 */
export async function setLegacyUrl({ signer, chipTableAddress, url, onStep = () => {} }) {
  const address = checkUrl(url);
  const account = await signer.getAddress();
  const before = await readLegacyGroup(signer.provider, chipTableAddress, account);
  if (!controlsLegacyGroup(before, account)) {
    throw new SealError("not-group-owner", "This account does not control a group of chips in the older registry.");
  }
  if (before.forwardsTo === address) {
    throw new SealError("same-url", "The chips already open that link.");
  }
  const table = new ethers.Contract(chipTableAddress, LEGACY_CHIP_TABLE_ABI, signer);
  await table.tsmSetUri.staticCall(address);
  onStep("confirm");
  const tx = await table.tsmSetUri(address);
  onStep("wait");
  const receipt = await tx.wait();
  const after = await readLegacyGroup(signer.provider, chipTableAddress, account);
  if (after.forwardsTo !== address) {
    throw new SealError("forward-not-applied", "The transaction went through but the registry still shows the old link.");
  }
  return { tx, receipt, before, after };
}

/* ---------- the two rules that decide what a holder may do ---------- */

/** Is this account the chip's owner in the registry? */
export function isOwner(state, account) {
  return !!state.enrolled && same(state.owner, account);
}

/**
 * Is the chip still locked to its current forwarding?
 * Mirrors ServicesRegistry.setNewPrimaryService:
 *   require(serviceTimelock < block.timestamp, "Timelock has not expired")
 */
export function lockStatus(state, nowSeconds = state.chainTime) {
  const locked = !(state.lockedUntil < nowSeconds);
  return {
    locked,
    endsAt: state.lockedUntil,
    endsDate: new Date(state.lockedUntil * 1000),
    secondsLeft: locked ? state.lockedUntil - nowSeconds + 1 : 0,
  };
}

/**
 * May `account` switch this chip to `target` (a readService result) right now?
 * Returns { ok: true } or { ok: false, code, endsDate? }.
 */
export function canSetForward(state, account, target, nowSeconds = state.chainTime) {
  if (!state.enrolled) return { ok: false, code: "not-enrolled" };
  if (!isOwner(state, account)) return { ok: false, code: "not-owner" };
  const lock = lockStatus(state, nowSeconds);
  if (lock.locked) return { ok: false, code: "locked", endsDate: lock.endsDate };
  if (!target || !target.exists) return { ok: false, code: "no-service" };
  if (target.serviceId === state.serviceId) return { ok: false, code: "same-service" };
  return { ok: true };
}

/* ---------- services (named forwarding settings) ---------- */

/** ARX's scripts turn a service name into its id this way (max 31 characters). */
export function serviceIdFromName(name) {
  const trimmed = String(name ?? "").trim();
  if (!trimmed) throw new SealError("bad-name", "The name is empty.");
  if (ethers.toUtf8Bytes(trimmed).length > 31) {
    throw new SealError("bad-name", "The name is too long. Keep it to 31 characters.");
  }
  return ethers.encodeBytes32String(trimmed);
}

/** Only real web addresses: https://… (or ipfs://…). */
export function checkUrl(url) {
  const text = String(url ?? "").trim();
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    throw new SealError("bad-url", "That is not a complete link. It should start with https://");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "ipfs:") {
    throw new SealError("bad-url", "The link must start with https://");
  }
  return text;
}

function contentRecord(url, appendId) {
  return {
    recordType: CONTENT_APP,
    content: ethers.hexlify(ethers.toUtf8Bytes(checkUrl(url))),
    appendId: !!appendId,
  };
}

/** Create a new service owned by the signer. One transaction. */
export async function createService(signer, servicesRegistryAddress, name, url, appendId = false) {
  const serviceId = serviceIdFromName(name);
  const record = contentRecord(url, appendId);
  const existing = await readService(signer.provider, servicesRegistryAddress, serviceId);
  if (existing.exists) {
    throw new SealError("name-taken", "That name is already in use. Pick another.");
  }
  const services = new ethers.Contract(servicesRegistryAddress, SERVICES_REGISTRY_ABI, signer);
  const tx = await services.createService(serviceId, [record]);
  return { serviceId, tx, receipt: await tx.wait() };
}

/**
 * Change the web address of a service the signer owns. One transaction, no
 * chip tap, and the lock-in does not apply: every chip pointing at this
 * service follows at once.
 */
export async function editServiceUrl(signer, servicesRegistryAddress, serviceId, url, appendId = false) {
  const record = contentRecord(url, appendId);
  const account = await signer.getAddress();
  const existing = await readService(signer.provider, servicesRegistryAddress, serviceId);
  if (!existing.exists) throw new SealError("no-service", "That link setting does not exist.");
  if (!same(existing.owner, account)) {
    throw new SealError("not-service-owner", "Only the account that created this link setting can change its link.");
  }
  if (!existing.hasUrl) {
    throw new SealError("no-url-record", "This link setting has no link to change.");
  }
  const services = new ethers.Contract(servicesRegistryAddress, SERVICES_REGISTRY_ABI, signer);
  const tx = await services.editServiceRecords(serviceId, [record]);
  return { serviceId, tx, receipt: await tx.wait() };
}

/* ---------- what the chip is asked to sign ---------- */

/**
 * Claim: the registry checks a chip signature over
 *   (the account sending the transaction, the hash of a recent block, extra data)
 * Source: PBTSimple._createSignedHash. The extra data is empty, as in ARX's script.
 */
export function claimMessage(account, blockHash) {
  return ethers.solidityPacked(["address", "bytes32", "bytes"], [account, blockHash, "0x"]);
}

/**
 * Change forwarding: the registry checks a chip signature over this structure.
 * Source: ServicesRegistry.setNewPrimaryService. Plain numbers (not BigInt) so
 * it survives being sent to a phone as JSON.
 */
export function setForwardTypedData(chainId, servicesRegistryAddress, serviceId, newTimelock, commitBlock) {
  return {
    domain: {
      name: "ERS",
      version: "2.0.0",
      chainId: Number(chainId),
      verifyingContract: servicesRegistryAddress,
    },
    types: {
      SetNewPrimaryService: [
        { name: "commitBlock", type: "uint256" },
        { name: "serviceId", type: "bytes32" },
        { name: "newTimelock", type: "uint256" },
      ],
    },
    value: { commitBlock: Number(commitBlock), serviceId, newTimelock: Number(newTimelock) },
  };
}

function requireChipSigned(expectedChipId, recovered) {
  if (!same(expectedChipId, recovered)) {
    throw new SealError(
      "wrong-chip",
      "That signature came from a different chip than the one you scanned first. Tap the same chip again."
    );
  }
}

/* ---------- claim ---------- */

/**
 * Make the signer's account the owner of the chip. Needs one tap of the chip
 * and one transaction. Anyone holding the chip can do this: that is the point.
 */
export async function claimChip({ signer, net, chipId, chip, onStep = () => {} }) {
  const provider = signer.provider;
  const account = await signer.getAddress();
  const state = await readChip(provider, net, chipId);

  if (!state.enrolled) throw new SealError("not-enrolled", "This chip is not in the registry on this network.");
  if (isOwner(state, account)) throw new SealError("already-owner", "This wallet already owns the chip.");
  if (!state.claimSupported) {
    throw new SealError("claim-unsupported", "This chip was enrolled through a contract this page cannot take ownership through.");
  }

  // The signature is tied to a recent block. We use the one before the newest:
  // the registry can only look up a block's fingerprint once a later block
  // exists, and a wallet's dry run would otherwise be refused.
  const block = await provider.getBlock((await provider.getBlockNumber()) - 1);
  onStep("tap");
  const signature = await chip.signMessage(claimMessage(account, block.hash));
  requireChipSigned(state.chipId, ethers.verifyMessage(ethers.getBytes(claimMessage(account, block.hash)), signature));

  const registrar = new ethers.Contract(state.projectRegistrar, PROJECT_REGISTRAR_ABI, signer);
  const args = [account, state.chipId, signature, block.number, false, "0x"];
  // Dry run first: a refusal costs nothing and comes back with its reason.
  await registrar.transferToken.staticCall(...args);
  onStep("confirm");
  const tx = await registrar.transferToken(...args);
  onStep("wait");
  const receipt = await tx.wait();

  const after = await readChip(provider, net, chipId);
  if (!isOwner(after, account)) {
    throw new SealError("claim-not-applied", "The transaction went through but the registry still names another owner.");
  }
  return { tx, receipt, state: after };
}

/* ---------- choose where the chip forwards ---------- */

/**
 * Point the chip at an existing service. Needs one tap and one transaction.
 * The signer must own the chip and the lock-in must be over.
 */
export async function setForward({ signer, net, chipId, serviceId, chip, onStep = () => {} }) {
  const provider = signer.provider;
  const account = await signer.getAddress();
  const state = await readChip(provider, net, chipId);
  if (!state.enrolled) throw new SealError("not-enrolled", "This chip is not in the registry on this network.");

  const target = await readService(provider, state.servicesRegistry, serviceId);
  const verdict = canSetForward(state, account, target);
  if (!verdict.ok) {
    const messages = {
      "not-owner": "This wallet does not own the chip yet. Take ownership first.",
      locked: `The chip is locked to its current link setting until ${verdict.endsDate?.toUTCString()}.`,
      "no-service": "That link setting does not exist yet. Create it first.",
      "same-service": "The chip already uses that link setting.",
    };
    throw new SealError(verdict.code, messages[verdict.code] ?? "This change is not possible right now.");
  }

  const { chainId } = await provider.getNetwork();
  const block = await provider.getBlock("latest");
  const newTimelock = block.timestamp + NEW_LOCK_SECONDS;
  const typed = setForwardTypedData(chainId, state.servicesRegistry, serviceId, newTimelock, block.number);

  onStep("tap");
  const signature = await chip.signTypedData(typed);
  requireChipSigned(state.chipId, ethers.verifyTypedData(typed.domain, typed.types, typed.value, signature));

  const services = new ethers.Contract(state.servicesRegistry, SERVICES_REGISTRY_ABI, signer);
  const args = [state.chipId, serviceId, newTimelock, block.number, signature];
  await services.setNewPrimaryService.staticCall(...args);
  onStep("confirm");
  const tx = await services.setNewPrimaryService(...args);
  onStep("wait");
  const receipt = await tx.wait();

  const after = await readChip(provider, net, chipId);
  if (after.serviceId !== serviceId) {
    throw new SealError("forward-not-applied", "The transaction went through but the registry still shows the old link setting.");
  }
  return { tx, receipt, state: after, lockedUntil: newTimelock };
}

/* ---------- can the wallet pay for the next step? ---------- */

// Gas each step needs, rounded up from what the tests measure on ARX's contracts.
export const GAS = {
  claim: 125000,
  createService: 145000,
  setForward: 95000,
  editService: 40000,
  legacyUrl: 35000,
};

/**
 * What the account holds on the wallet's network, and roughly what `gasUnits`
 * of work costs there right now. "enough" leaves room for the price to double.
 */
export async function costCheck(provider, account, gasUnits) {
  const [balance, fees] = await Promise.all([provider.getBalance(account), provider.getFeeData()]);
  const price = fees.maxFeePerGas ?? fees.gasPrice ?? 0n;
  const cost = price * BigInt(gasUnits);
  return { balance, cost, enough: balance > 0n && balance >= cost * 2n };
}

/* ---------- registry refusals, in plain words ---------- */

const REFUSALS = [
  ["Caller must be chip owner", "The registry says this wallet does not own the chip. Take ownership first."],
  ["Timelock has not expired", "The chip is still locked to its current link setting."],
  ["Signature expired", "Too much time passed between the tap and the transaction. Try again and confirm quickly."],
  ["Block number must be within maxBlockWindow", "Too much time passed between the tap and the transaction. Try again and confirm quickly."],
  ["Invalid signature", "The registry did not accept the chip's signature. Tap the same chip again."],
  ["Service does not exist", "That link setting does not exist."],
  ["ServiceId already taken", "That name is already in use. Pick another."],
  ["Service already set as primary service", "The chip already uses that link setting."],
  ["Primary service cannot be secondary service", "That link setting is already attached to this chip in a secondary role, so it cannot become the main one."],
  ["Caller must be service owner", "Only the account that created this link setting can change it."],
  ["Chip must be minted", "The chip's maker has not issued its ownership record, so ownership cannot be taken here."],
];

/** Turn any error from this module, the wallet or the registry into one plain sentence. */
export function explain(error) {
  if (error instanceof SealError) return error.message;
  const text = [error?.reason, error?.shortMessage, error?.info?.error?.message, error?.message].filter(Boolean).join(" | ");
  if (error?.code === "ACTION_REJECTED" || /user rejected|user denied/i.test(text)) {
    return "You cancelled it in your wallet. Nothing was changed.";
  }
  for (const [needle, plain] of REFUSALS) {
    if (text.includes(needle)) return plain;
  }
  // The chip was not read: the browser's window was closed, timed out, or lost the chip.
  if (/^NFC/.test(error?.name ?? "") || error?.name === "NotAllowedError" || error?.name === "AbortError") {
    return "The chip was not read. Try again, and keep the chip still on the phone or reader until the window closes by itself.";
  }
  if (error?.code === "INSUFFICIENT_FUNDS" || /insufficient funds/i.test(text)) {
    return "The account does not hold enough to pay the network fee.";
  }
  return "It did not work: " + (error?.shortMessage || error?.reason || error?.message || "unknown reason");
}
