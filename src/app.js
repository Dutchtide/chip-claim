// The page. All registry rules live in ers.js; this file only shows things and
// reacts to buttons.

import { ethers } from "ethers";
import { NETWORKS, LEGACY, ARX_TAP_DOMAIN } from "./networks.js";
import { phoneChip, pairedPhoneChip, readerChip } from "./chip.js";
import "./motion.js";
import {
  readChip,
  readService,
  readLegacy,
  readLegacyGroup,
  costCheck,
  GAS,
  controlsLegacyGroup,
  setLegacyUrl,
  isOwner,
  lockStatus,
  claimChip,
  setForward,
  createService,
  editServiceUrl,
  serviceIdFromName,
  checkUrl,
  explain,
} from "./ers.js";

const $ = (id) => document.getElementById(id);
const same = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();
const short = (address) => address.slice(0, 6) + "…" + address.slice(-4);
const when = (date) => date.toLocaleString(undefined, { dateStyle: "long", timeStyle: "short" });

const app = {
  networks: { ...NETWORKS },
  net: null,
  reader: null, // reads the registry, no wallet needed
  signer: null, // the connected wallet
  account: null,
  chip: null, // the physical chip (or the pretend one in practice mode)
  chipId: null,
  state: null, // what the registry says about the chip
  practice: null,
  legacy: null, // what ARX's older registry says about the chip
  walletChain: null,
};

/* ---------- small helpers for showing things ---------- */

function say(text, bad = false) {
  const bar = $("bar");
  bar.textContent = text;
  bar.className = text ? (bad ? "show bad" : "show") : "";
}

function fail(error) {
  console.error(error);
  say(explain(error), true);
}

function setText(el, text) {
  el.textContent = text;
}

function linkTo(url) {
  const a = document.createElement("a");
  a.href = url;
  a.textContent = url;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}

function note(container, kind, text) {
  container.replaceChildren();
  if (!text) return;
  const div = document.createElement("div");
  div.className = "note " + kind;
  div.textContent = text;
  container.append(div);
}

async function busy(button, label, work) {
  const original = button.textContent;
  button.disabled = true;
  button.textContent = label;
  document.body.classList.add("working"); // the dot flower shows rings while we wait
  const scanning = ["scan", "reader", "pair"].includes(button.id);
  document.body.classList.remove("scanned");
  if (scanning) document.body.classList.add("scanning");
  let read = false;
  try {
    const result = await work();
    read = scanning;
    return result;
  } catch (error) {
    fail(error);
    return undefined;
  } finally {
    if (read) document.body.classList.add("scanned"); // set before "scanning" goes, so the flower bursts
    document.body.classList.remove("scanning");
    button.disabled = false;
    document.body.classList.remove("working");
    // Put the label back, unless the work itself gave the button a new one.
    if (button.textContent === label) button.textContent = original;
  }
}

const STEP_WORDS = {
  tap: "Hold the chip to the phone, or lay it on the reader, now…",
  confirm: "Now confirm in your wallet…",
  wait: "Sent. Waiting for the network…",
};

/* ---------- network ---------- */

function makeReader(net) {
  const url = net.rpc.startsWith("/") ? location.origin + net.rpc : net.rpc;
  const provider = new ethers.JsonRpcProvider(url, net.chainId, { staticNetwork: true });
  if (net.key === "practice") provider.pollingInterval = 400; // the pretend chain answers at once
  return provider;
}

function chooseNetwork(key) {
  app.net = app.networks[key];
  app.reader = makeReader(app.net);
  app.signer = null;
  app.account = null;
  setText($("connect"), app.practice ? "Connect the pretend wallet" : "Connect wallet");
  setText(
    $("network-note"),
    app.net.real
      ? "The real registry. Reading is free. A change here is what visitors get when they tap the chip, and costs a network fee, usually under one cent."
      : app.net.key === "practice"
        ? "A pretend registry for trying the steps."
        : "A test copy of the registry, for trying things out. Free, and nothing here affects real chips. A chip appears here only if its maker enrolled it on the test network."
  );
  setText($("wallet-note"), "");
  if (app.chipId) refresh().catch(fail);
  else render();
}

/* ---------- reading the chip's entry ---------- */

async function refresh() {
  if (!app.chipId) return;
  app.state = await readChip(app.reader, app.net, app.chipId); // reading never needs the wallet
  await checkLegacy();
  render();
}

// A chip can work when tapped without being in the registry this page edits:
// ARX's server looks in an older registry first.
async function checkLegacy() {
  app.legacy = null;
  if (app.practice || app.state?.enrolled) return;
  const publicKey = app.chip?.publicKey ?? storedChip(app.chipId)?.publicKey;
  if (!publicKey) {
    app.legacy = { unknown: true };
    return;
  }
  try {
    const provider = new ethers.JsonRpcProvider(LEGACY.rpc, LEGACY.chainId, { staticNetwork: true });
    app.legacy = await readLegacy(provider, LEGACY.chipTable, publicKey);
  } catch (error) {
    console.error(error);
    app.legacy = { unknown: true, failed: true };
  }
}

function missingText(chipId) {
  const legacy = app.legacy;
  const start = `Chip ${chipId} is not registered in this registry. `;
  const other = app.net.real ? "" : "If it is a real chip, switch the registry above to the real one. ";
  if (legacy?.unknown) {
    return (
      start +
      other +
      "It may still open a link when tapped: ARX also keeps an older registry, which this page can check only after reading the chip itself" +
      (legacy.failed ? " (that check did not go through just now)." : ", not from a typed id.")
    );
  }
  return start + other + "It is not in ARX's older registry either, so a tap opens ARX's default page. A maker has to enrol the chip before its link can be changed; this page cannot do that.";
}

// A chip in the older registry: no owner to claim, one address for a whole group.
const inLegacy = () => !!app.legacy?.exists && !app.state?.enrolled;

function renderLegacy() {
  const { legacy, account } = app;
  const mine = controlsLegacyGroup(legacy, account);
  $("chip-card").hidden = false;
  $("chip-missing").hidden = true;
  setText($("c-id"), app.chipId ?? "Not scanned. This is your whole group.");
  setText($("wallet-text"), "Connect the wallet that controls the group. It pays the network fee on the Optimism network, usually under one cent.");
  setText($("c-registry"), "ARX's older registry, on the Optimism network. ARX's server looks here first.");
  setText($("c-owner"), "No single owner. The older registry has no owner per chip.");
  $("c-forward").replaceChildren(linkTo(legacy.forwardsTo));
  setText(
    $("c-control"),
    mine
      ? `Your wallet (${short(legacy.controller)}). One change applies to every chip in the group.`
      : `Only the account ${short(legacy.controller)}. It sets one link for its whole group of chips.`
  );
  setText($("c-lock"), "Not locked.");

  $("s-wallet").classList.remove("off");
  if (account) setText($("connect"), `Connected: ${short(account)}`);
  $("s-claim").classList.add("off");
  $("claim").hidden = true;
  setText($("claim-text"), "Not needed for this chip. The older registry has no owner per chip, so there is no ownership to take.");
  note($("claim-note"), "", "");

  $("s-forward").classList.toggle("off", !account);
  for (const id of ["forward-locked", "forward-edit", "forward-new"]) $(id).hidden = true;
  $("forward-legacy").hidden = !account;
  $("legacy-form").hidden = !mine;
  setText(
    $("legacy-text"),
    mine
      ? `Your wallet controls this group. Every chip in it opens ${legacy.forwardsTo} today. A change here applies to all of them at once, for every visitor.`
      : `The connected wallet does not control this group. Connect the wallet ${legacy.controller} to change the link.`
  );
}

// The small flower sits on the step that is yours to do next.
function markLive() {
  const { state, account } = app;
  let live = "s-scan";
  if (inLegacy()) live = !account ? "s-wallet" : "s-forward";
  else if (state?.enrolled) live = !account ? "s-wallet" : !isOwner(state, account) ? "s-claim" : "s-forward";
  for (const id of ["s-scan", "s-wallet", "s-claim", "s-forward"]) $(id).classList.toggle("live", id === live);
}

function render() {
  renderMain();
  easeRender();
  if (app.chipId && storedChip(app.chipId) && !document.activeElement?.closest?.("#chip-list")) noteChip();
}

function renderMain() {
  const { state, account } = app;
  markLive();
  $("forward-legacy").hidden = true;
  if (inLegacy()) return renderLegacy();
  setText($("wallet-text"), "Needed only to change something. Your wallet is your account: it becomes the chip's owner and pays the network fee, usually under one cent.");
  const has = !!state;
  const enrolled = has && state.enrolled;

  $("chip-card").hidden = !enrolled;
  $("chip-missing").hidden = !(has && !enrolled);
  if (has && !enrolled) {
    setText($("chip-missing"), missingText(state.chipId));
  }

  $("s-wallet").classList.toggle("off", !enrolled);
  $("s-claim").classList.toggle("off", !(enrolled && account));
  $("s-forward").classList.toggle("off", !(enrolled && account));
  if (!enrolled) return;

  const mine = isOwner(state, account);
  const lock = lockStatus(state);
  const controlsService = !!account && state.service.exists && same(state.service.owner, account);

  setText($("c-id"), state.chipId);
  setText($("c-registry"), app.net.real ? "ARX's registry, on the Base network" : `ARX's registry: ${app.net.label}`);
  setText($("c-owner"), mine ? `You (${short(state.owner)})` : state.owner);
  $("c-forward").replaceChildren(state.forwardsTo ? linkTo(state.forwardsTo) : "Nothing this page can read");
  setText(
    $("c-control"),
    controlsService
      ? "Your wallet. You can edit the link at any time."
      : `The account ${short(state.service.owner)} can edit the link at any time. It created the link setting “${state.service.name ?? "unnamed"}” that this chip uses.`
  );
  setText(
    $("c-lock"),
    lock.locked
      ? `Until ${when(lock.endsDate)}. Before then the chip cannot be switched to another link setting, not even by its owner.`
      : "Not locked. The owner can switch the chip to another link setting now."
  );

  // Step 2
  if (account) setText($("connect"), `Connected: ${short(account)}`);

  // Step 3
  $("claim").hidden = mine;
  if (mine) {
    setText($("claim-text"), "Your wallet owns this chip.");
    note($("claim-note"), "", "");
  } else {
    setText(
      $("claim-text"),
      "Makes your wallet the chip's owner in the registry. Only the owner can change the link. You prove you hold the chip by tapping it once more, then you confirm in your wallet."
    );
    if (!state.claimSupported) {
      $("claim").hidden = true;
      note($("claim-note"), "warn", "The maker enrolled this chip through its own contract, and this page cannot take ownership through it. Ask the maker.");
    } else {
      note($("claim-note"), "", "");
    }
  }

  // Step 4
  const lockedBox = $("forward-locked");
  $("forward-edit").hidden = !(account && controlsService);
  $("forward-new").hidden = !(account && mine && !lock.locked);
  lockedBox.hidden = true;
  if (account && !mine) {
    lockedBox.hidden = false;
    setText(lockedBox, "Take ownership first (step 3). Only the owner can change the link.");
  } else if (account && lock.locked) {
    lockedBox.hidden = false;
    setText(
      lockedBox,
      controlsService
        ? `The chip is locked to its current link setting until ${when(lock.endsDate)}. Your wallet controls that setting, so you can still change the link below.`
        : `The chip is locked to its current link setting until ${when(lock.endsDate)}. The maker chose this lock when enrolling the chip and nobody can shorten it. Until then only ${short(state.service.owner)} can change the link. Come back after that date.`
    );
  }
  if (!$("new-name").value) {
    $("new-name").value = `chip-${state.chipId.slice(2, 8).toLowerCase()}-${Math.random().toString(16).slice(2, 6)}`;
  }
}

/* ---------- step 1: scan ---------- */

async function gotChip(chipId) {
  app.chipId = ethers.getAddress(chipId);
  app.state = null;
  app.groupOnly = false;
  $("s-done").hidden = true;
  say("Reading the registry…");
  await refresh();
  // A newly scanned chip may live on another network than the wallet is on.
  if (app.account && !app.practice && app.walletChain !== walletNet().chainId) {
    app.signer = null;
    app.account = null;
    setText($("connect"), "Connect wallet");
    render();
  }
  await showCost();
  rememberPlace();
  const noted = noteChip();
  if (noted && app.chip) {
    say(noted.isNew ? `New chip. Added to your list as “${noted.entry.label}”.` : `This is “${noted.entry.label}”.`);
  } else {
    say("");
  }
}

$("scan").addEventListener("click", () =>
  busy($("scan"), "Hold the chip to the phone or reader…", async () => {
    say("");
    STEP_WORDS.tap = "Hold the chip to the phone, or lay it on the reader, now…";
    app.chip = app.practice ? practiceChip() : phoneChip();
    await gotChip(await app.chip.getId());
  })
);

$("reader").addEventListener("click", () =>
  busy($("reader"), "Lay the chip on the reader…", async () => {
    say("");
    $("reader-help").hidden = true;
    app.chip = await readerChip((link) => {
      $("reader-consent").href = link;
      $("reader-help").hidden = false;
    });
    STEP_WORDS.tap = "Lay the chip on the reader now…";
    await gotChip(await app.chip.getId());
  })
);

$("pair").addEventListener("click", () =>
  busy($("pair"), "Waiting for your phone…", async () => {
    say("");
    app.chip = await pairedPhoneChip((qr) => {
      $("pair-qr").src = qr;
      $("pairing").hidden = false;
    });
    $("pairing").hidden = true;
    say("Phone connected. Now tap the chip on the phone.");
    await gotChip(await app.chip.getId());
  })
);

$("lookup").addEventListener("click", () =>
  busy($("lookup"), "Looking…", async () => {
    const typed = $("manual-id").value.trim();
    if (!ethers.isAddress(typed)) throw new Error("That is not a chip id. It is 0x followed by 40 letters and digits.");
    app.chip = null; // a typed id is not a scan
    await gotChip(typed);
  })
);

/* ---------- step 2: wallet ---------- */

// The network the wallet has to be on for the chip in hand.
function walletNet() {
  if (inLegacy()) return LEGACY;
  return { ...app.net, name: { base: "Base", sepolia: "Sepolia" }[app.net.key] ?? "the practice network" };
}

async function connectWallet(target = walletNet()) {
  if (app.practice) {
    const provider = makeReader(app.net);
    app.signer = await provider.getSigner(app.practice.holder);
    app.account = app.practice.holder;
    return;
  }
  if (!window.ethereum) {
    throw new Error("No wallet found in this browser. Open this page inside your wallet app's browser, or install a wallet extension on a computer.");
  }
  const provider = new ethers.BrowserProvider(window.ethereum, "any");
  await provider.send("eth_requestAccounts", []);
  const wanted = "0x" + target.chainId.toString(16);
  try {
    await provider.send("wallet_switchEthereumChain", [{ chainId: wanted }]);
  } catch (error) {
    if (error?.code !== 4902 && error?.error?.code !== 4902) throw error;
    await provider.send("wallet_addEthereumChain", [
      {
        chainId: wanted,
        chainName: target.name,
        nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
        rpcUrls: [target.rpc],
        blockExplorerUrls: [target.explorer],
      },
    ]);
  }
  const { chainId } = await provider.getNetwork();
  if (Number(chainId) !== target.chainId) throw new Error(`The wallet did not switch to ${target.name}. Switch it there and try again.`);
  app.signer = await provider.getSigner();
  app.account = await app.signer.getAddress();
  app.walletChain = target.chainId;
  watchWallet();
}

// 10: if the account or network is changed inside the wallet, start step 2 again
// instead of failing later with a confusing message.
let watching = false;
function watchWallet() {
  if (watching || !window.ethereum?.on) return;
  watching = true;
  const dropped = (why) => {
    if (!app.account) return;
    app.signer = null;
    app.account = null;
    app.walletChain = null;
    if (app.groupOnly) {
      app.legacy = null;
      app.groupOnly = false;
    }
    setText($("connect"), "Connect wallet");
    setText($("wallet-note"), "");
    render();
    say(why);
  };
  window.ethereum.on("accountsChanged", (accounts) => {
    if (!accounts?.length || accounts[0].toLowerCase() !== app.account?.toLowerCase()) {
      dropped("The wallet switched to another account. Connect it again (step 2).");
    }
  });
  window.ethereum.on("chainChanged", (chainId) => {
    if (app.walletChain && Number(chainId) !== app.walletChain) {
      dropped("The wallet switched to another network. Connect it again (step 2).");
    }
  });
}

// 6: say up front what the wallet holds and what the next step costs.
function trimEth(wei) {
  if (wei === 0n) return "0";
  if (wei < 1000000000000n) return "less than 0.000001";
  return Number(ethers.formatEther(wei)).toFixed(6).replace(/0+$/, "").replace(/\.$/, "");
}

async function showCost() {
  const box = $("wallet-note");
  const account = app.account;
  if (!account || !app.signer) return setText(box, "");
  let gas;
  if (inLegacy()) gas = GAS.legacyUrl;
  else if (!app.state?.enrolled) return setText(box, "");
  else if (!isOwner(app.state, account)) gas = GAS.claim;
  else if (same(app.state.service.owner, account)) gas = GAS.editService;
  else gas = GAS.createService + GAS.setForward;
  try {
    const where = inLegacy() ? "Optimism" : walletNet().name;
    const check = await costCheck(app.signer.provider, account, gas);
    if (account !== app.account) return;
    const holds = `This wallet holds ${trimEth(check.balance)} ETH on ${where}. The next step costs ${check.cost < 1000000000000n ? "" : "about "}${trimEth(check.cost)} ETH.`;
    box.className = check.enough ? "small gap" : "note bad";
    setText(box, check.enough ? holds : `${holds} That is not enough: send a little ETH to this wallet on the ${where} network first.`);
  } catch (error) {
    console.error(error);
    setText(box, "");
  }
}

$("connect").addEventListener("click", () =>
  busy($("connect"), "Opening your wallet…", async () => {
    say("");
    await connectWallet();
    if (app.groupOnly) render();
    else await refresh();
    await showCost();
  })
);

// Without a chip: go straight to the group this wallet controls in the older registry.
$("group").addEventListener("click", () =>
  busy($("group"), "Opening your wallet…", async () => {
    say("");
    await connectWallet(LEGACY);
    const reader = new ethers.JsonRpcProvider(LEGACY.rpc, LEGACY.chainId, { staticNetwork: true });
    const group = await readLegacyGroup(reader, LEGACY.chipTable, app.account);
    if (!group.exists) {
      const account = app.account;
      app.signer = null;
      app.account = null;
      throw new Error(`The wallet ${short(account)} does not control a group of chips in ARX's older registry. Switch to the right account in your wallet and try again.`);
    }
    app.chipId = null;
    app.chip = null;
    app.state = null;
    app.legacy = group;
    app.groupOnly = true;
    render();
    await showCost();
    $("s-forward").scrollIntoView({ behavior: "smooth", block: "nearest" });
  })
);

/* ---------- step 3: claim ---------- */

function needChip() {
  if (!app.chip) throw new Error("Read the chip first (step 1). A lookup by id is not enough: the chip itself has to sign.");
  return app.chip;
}

$("claim").addEventListener("click", () =>
  busy($("claim"), "Working…", async () => {
    const result = await claimChip({
      signer: app.signer,
      net: app.net,
      chipId: app.chipId,
      chip: needChip(),
      onStep: (step) => say(STEP_WORDS[step]),
    });
    app.state = result.state;
    render();
    await showCost();
    say("Your wallet now owns this chip.");
  })
);

/* ---------- step 4: choose the address ---------- */

$("edit-go").addEventListener("click", () =>
  busy($("edit-go"), "Working…", async () => {
    const url = checkUrl($("edit-url").value);
    say(STEP_WORDS.confirm);
    const before = app.state.service.url;
    const result = await editServiceUrl(app.signer, app.state.servicesRegistry, app.state.serviceId, url, app.state.service.appendId);
    if (before) memory.set("previous-" + app.state.serviceId.toLowerCase(), before);
    $("edit-url").value = "";
    await refresh();
    done(result.receipt.hash);
  })
);

// On the real registry the change is shown first and needs a second press.
function resetConfirm() {
  $("new-confirm").hidden = true;
  $("new-go").hidden = false;
  note($("existing-note"), "", "");
}
["new-url", "new-name", "new-append"].forEach((id) => $(id).addEventListener("input", resetConfirm));

async function planForward() {
  const url = checkUrl($("new-url").value);
  const name = $("new-name").value.trim();
  const serviceId = serviceIdFromName(name);
  const appendId = $("new-append").checked;
  const existing = await readService(app.signer.provider, app.state.servicesRegistry, serviceId);
  if (existing.exists) {
    if (!same(existing.owner, app.account)) {
      throw new Error(`The name “${name}” is already used by another account. Pick a different name.`);
    }
    if (existing.url !== url || existing.appendId !== appendId) {
      throw new Error(`You already have a link setting called “${name}” that opens ${existing.url}. Pick a different name, or type that same link.`);
    }
  }
  return { url, name, serviceId, appendId, existing };
}

$("new-go").addEventListener("click", () =>
  busy($("new-go"), "Checking…", async () => {
    say("");
    needChip();
    const plan = await planForward();
    if (app.net.real) {
      note(
        $("existing-note"),
        "warn",
        `This is the real registry. Today the chip opens ${app.state.forwardsTo ?? "nothing"}. After this, anyone who taps it gets ${plan.url}${plan.appendId ? " followed by the chip's id" : ""}.`
      );
      $("new-go").hidden = true;
      $("new-confirm").hidden = false;
      return;
    }
    await applyForward(plan);
  })
);

$("new-confirm").addEventListener("click", () =>
  busy($("new-confirm"), "Working…", async () => {
    await applyForward(await planForward());
    resetConfirm();
  })
);

async function applyForward(plan) {
  if (!plan.existing.exists) {
    say("First confirmation: creating the link setting. Confirm in your wallet…");
    await createService(app.signer, app.state.servicesRegistry, plan.name, plan.url, plan.appendId);
  }
  const result = await setForward({
    signer: app.signer,
    net: app.net,
    chipId: app.chipId,
    serviceId: plan.serviceId,
    chip: needChip(),
    onStep: (step) => say(STEP_WORDS[step]),
  });
  app.state = result.state;
  render();
  done(result.receipt.hash);
}

/* ---------- step 4, older registry: one address for the whole group ---------- */

function resetLegacyConfirm() {
  $("legacy-confirm").hidden = true;
  $("legacy-go").hidden = false;
  note($("legacy-note"), "", "");
}
$("legacy-url").addEventListener("input", resetLegacyConfirm);

// Always shown first, then a second press: this changes live chips.
$("legacy-go").addEventListener("click", () => {
  try {
    say("");
    const url = checkUrl($("legacy-url").value);
    note($("legacy-note"), "warn", `Today every chip in your group opens ${app.legacy.forwardsTo}. After this, anyone who taps one gets ${url}.`);
    $("legacy-go").hidden = true;
    $("legacy-confirm").hidden = false;
  } catch (error) {
    fail(error);
  }
});

$("legacy-confirm").addEventListener("click", () =>
  busy($("legacy-confirm"), "Working…", async () => {
    const result = await setLegacyUrl({
      signer: app.signer,
      chipTableAddress: LEGACY.chipTable,
      url: $("legacy-url").value,
      onStep: (step) => say(STEP_WORDS[step]),
    });
    memory.set("previous-" + result.after.controller.toLowerCase(), result.before.forwardsTo);
    app.legacy = result.after;
    resetLegacyConfirm();
    $("legacy-url").value = "";
    render();
    doneLegacy(result);
    await showCost();
  })
);

function doneLegacy(result) {
  say("");
  const first = document.createElement("p");
  first.append("Every chip in your group now opens ", linkTo(result.after.forwardsTo), ".");
  const test = document.createElement("p");
  test.textContent = `To test it: tap a chip with a phone, as a visitor would. Allow a minute or two. Before this it was ${result.before.forwardsTo}; set that again here if you want it back.`;
  const receipt = document.createElement("p");
  receipt.className = "small";
  receipt.append("Public record of the change: ", linkTo(`${LEGACY.explorer}/tx/${result.receipt.hash}`));
  $("done-text").replaceChildren(first, test, receipt);
  $("s-done").hidden = false;
  $("s-done").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

/* ---------- step 5: result ---------- */

function done(txHash) {
  say("");
  const box = $("done-text");
  const { state } = app;
  const first = document.createElement("p");
  first.append("The chip now opens ", state.forwardsTo ? linkTo(state.forwardsTo) : "the new link", ".");
  const test = document.createElement("p");
  test.textContent =
    app.net.key === "practice"
      ? "In real use you would now test it by tapping the chip with a phone."
      : `To test it: close this page and tap the chip with a phone, as a visitor would. The phone first opens ${ARX_TAP_DOMAIN} (ARX's own web address, fixed inside the chip), which looks the chip up in the registry and passes the visitor on. Allow a minute or two for the change to show.`;
  const lock = lockStatus(state);
  const later = document.createElement("p");
  later.className = "small";
  later.textContent =
    "You can edit this link again at any time, from this page, with no tap." +
    (lock.locked ? ` Switching the chip to another link setting is possible after ${when(lock.endsDate)}.` : "");
  box.replaceChildren(first, test, later);
  if (app.net.explorer && txHash) {
    const receipt = document.createElement("p");
    receipt.className = "small";
    receipt.append("Public record of the change: ", linkTo(`${app.net.explorer}/tx/${txHash}`));
    box.append(receipt);
  }
  $("s-done").hidden = false;
  $("s-done").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

/* ---------- practice mode (npm run demo) ---------- */

function practiceChip() {
  const wallet = new ethers.Wallet(app.practice.chipKey);
  return {
    getId: async () => wallet.address,
    signMessage: (messageHex) => wallet.signMessage(ethers.getBytes(messageHex)),
    signTypedData: (typed) => wallet.signTypedData(typed.domain, typed.types, typed.value),
  };
}

async function startPractice() {
  const response = await fetch("/practice.json");
  if (!response.ok) throw new Error("Practice mode needs the practice server: run “npm run demo”.");
  app.practice = await response.json();
  app.networks = { practice: app.practice.net };
  $("practice").style.display = "block";
  setText($("scan"), "Read the pretend chip");
  $("other-ways").hidden = true;
  $("group-box").hidden = true;
  setText($("connect"), "Connect the pretend wallet");

  const skip = document.createElement("button");
  skip.className = "link";
  skip.textContent = "Practice only: jump ahead in time, past the lock-in";
  skip.addEventListener("click", async () => {
    const provider = makeReader(app.net);
    await provider.send("evm_increaseTime", [3600]);
    await provider.send("evm_mine", []);
    await refresh();
    say("One hour later…");
  });
  $("forward-locked").after(skip);
}

/* ---------- small conveniences ---------- */

// Things this browser may remember: your network, and the address a setting had
// before you changed it. Private windows may refuse; then nothing is remembered.
const memory = {
  get(key) {
    try {
      return localStorage.getItem("chip-claim-" + key);
    } catch {
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem("chip-claim-" + key, value);
    } catch {
      // nothing to do
    }
  },
};

let quietTimer;
function sayBriefly(text) {
  say(text);
  clearTimeout(quietTimer);
  quietTimer = setTimeout(() => $("bar").textContent === text && say(""), 1800);
}

async function copy(text, what) {
  try {
    await navigator.clipboard.writeText(text);
    sayBriefly(`${what} copied.`);
  } catch {
    say(`Could not copy. Here it is: ${text}`);
  }
}

// An address with a Copy button and, where there is a public explorer, a link to it.
function addressLine(el, address, { lead = "", explorer = null } = {}) {
  const text = document.createElement("span");
  text.textContent = lead + address;
  const button = document.createElement("button");
  button.className = "mini";
  button.type = "button";
  button.textContent = "Copy";
  button.addEventListener("click", () => copy(address, "Address"));
  el.replaceChildren(text, button);
  if (explorer) {
    const link = document.createElement("a");
    link.href = `${explorer}/address/${address}`;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.className = "small";
    link.style.marginLeft = "10px";
    link.textContent = "View";
    el.append(link);
  }
}

// The page's own address carries the chip and network, so a lookup can be bookmarked or sent.
function chipLink() {
  const url = new URL(location.href);
  if (app.chipId) url.searchParams.set("chip", app.chipId);
  else url.searchParams.delete("chip");
  if (!app.practice) url.searchParams.set("net", app.net.key);
  return url;
}

function rememberPlace() {
  if (app.practice) return;
  memory.set("network", app.net.key);
  history.replaceState(null, "", chipLink());
}

$("copy-link").addEventListener("click", () => copy(chipLink().toString(), "A link to this record was"));

$("refresh").addEventListener("click", () =>
  busy($("refresh"), "Reading…", async () => {
    if (app.groupOnly) {
      const reader = new ethers.JsonRpcProvider(LEGACY.rpc, LEGACY.chainId, { staticNetwork: true });
      app.legacy = await readLegacyGroup(reader, LEGACY.chipTable, app.legacy.controller);
      render();
    } else {
      await refresh();
    }
    await showCost();
    sayBriefly("Up to date.");
  })
);

$("forget").addEventListener("click", () => {
  app.signer = null;
  app.account = null;
  app.walletChain = null;
  if (app.groupOnly) {
    app.legacy = null;
    app.groupOnly = false;
  }
  setText($("connect"), app.practice ? "Connect the pretend wallet" : "Connect wallet");
  setText($("wallet-note"), "");
  render();
  say("Pick the other account in your wallet, then connect again.");
});

// Enter in a field presses that field's first button. It never presses a final "Yes".
for (const [field, button] of [
  ["manual-id", "lookup"],
  ["edit-url", "edit-go"],
  ["new-url", "new-go"],
  ["new-name", "new-go"],
  ["legacy-url", "legacy-go"],
]) {
  $(field).addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !$(button).hidden && !$(button).disabled) {
      event.preventDefault();
      $(button).click();
    }
  });
}

// "Put the previous link back": fills the field, it does not send anything.
function offerPrevious(buttonId, fieldId, key, current) {
  const previous = memory.get("previous-" + key.toLowerCase());
  const button = $(buttonId);
  button.hidden = !previous || previous === current;
  if (button.hidden) return;
  button.textContent = `Put the previous link back: ${previous}`;
  button.onclick = () => {
    $(fieldId).value = previous;
    $(fieldId).dispatchEvent(new Event("input"));
    $(fieldId).focus();
  };
}

// Called at the end of every render.
function easeRender() {
  const { state, account, legacy } = app;
  const showing = !$("chip-card").hidden;
  $("record-tools").hidden = !showing;
  $("copy-link").hidden = !app.chipId || !!app.practice;
  $("forget").hidden = !account;
  if (!showing) return;

  if (inLegacy()) {
    if (app.chipId) addressLine($("c-id"), app.chipId);
    const mine = controlsLegacyGroup(legacy, account);
    addressLine($("c-control"), legacy.controller, {
      lead: mine ? "Your wallet. One change applies to every chip in the group. " : "Only this account, for its whole group of chips: ",
      explorer: LEGACY.explorer,
    });
    if (mine) {
      if (!$("legacy-url").value) $("legacy-url").value = legacy.forwardsTo;
      offerPrevious("legacy-prev", "legacy-url", legacy.controller, legacy.forwardsTo);
    }
    return;
  }
  if (!state?.enrolled) return;
  addressLine($("c-id"), state.chipId);
  addressLine($("c-owner"), state.owner, { lead: isOwner(state, account) ? "Your wallet: " : "", explorer: app.net.explorer });
  if (account && same(state.service.owner, account)) {
    if (!$("edit-url").value && state.service.url) $("edit-url").value = state.service.url;
    offerPrevious("edit-prev", "edit-url", state.serviceId, state.service.url);
  }
}

/* ---------- your chips: a list kept in this browser ---------- */

// For someone with a handful of identical-looking chips: each scanned chip gets
// a number and a name, and scanning it again shows which one it is. The chip's
// public key is kept too (it is not a secret), so the older registry can be
// checked later from the list without scanning again.

const listKey = () => (app.practice ? "practice-chips" : "chips");

function loadChips() {
  try {
    const list = JSON.parse(memory.get(listKey()) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveChips(list) {
  memory.set(listKey(), JSON.stringify(list));
}

function storedChip(chipId) {
  return loadChips().find((chip) => same(chip.id, chipId)) ?? null;
}

function whereListed() {
  if (app.state?.enrolled) return app.net.real ? "Base registry" : app.net.key === "practice" ? "Practice registry" : "Test registry";
  if (app.legacy?.exists) return "Older registry";
  if (app.legacy?.unknown) return "Read it to check";
  return "Not in a registry";
}

// Add the chip in hand to the list, or bring its row up to date.
function noteChip() {
  if (!app.chipId) return null;
  const list = loadChips();
  let entry = list.find((chip) => same(chip.id, app.chipId));
  const isNew = !entry;
  if (isNew) {
    const number = list.reduce((most, chip) => Math.max(most, chip.n || 0), 0) + 1;
    entry = { id: app.chipId, n: number, label: `Chip ${number}` };
    list.push(entry);
  }
  if (app.chip?.publicKey) entry.publicKey = app.chip.publicKey;
  const where = whereListed();
  // A typed lookup cannot see the older registry; do not overwrite what a scan found.
  if (!(app.legacy?.unknown && entry.where)) {
    entry.where = where;
    entry.opens = inLegacy() ? app.legacy.forwardsTo : app.state?.forwardsTo ?? null;
  }
  saveChips(list);
  renderList();
  return { entry, isNew };
}

function renderList() {
  const list = loadChips();
  $("s-list").hidden = list.length === 0;
  // Written out ("3 CHIPS") so it is not mistaken for a step number.
  setText($("list-count"), `${list.length} ${list.length === 1 ? "CHIP" : "CHIPS"}`);
  const rows = list.map((chip) => {
    const row = document.createElement("li");
    if (same(chip.id, app.chipId)) row.className = "current";

    const mark = document.createElement("span");
    mark.className = "mark";
    mark.setAttribute("aria-hidden", "true");

    const name = document.createElement("input");
    name.type = "text";
    name.value = chip.label;
    name.maxLength = 40;
    name.setAttribute("aria-label", `Name for chip ${chip.n}`);
    name.addEventListener("change", () => {
      const all = loadChips();
      const mine = all.find((other) => same(other.id, chip.id));
      if (!mine) return;
      mine.label = name.value.trim() || `Chip ${mine.n}`;
      name.value = mine.label;
      saveChips(all);
    });

    const id = document.createElement("span");
    id.className = "meta mono";
    id.textContent = short(chip.id);
    id.title = chip.id;

    const about = document.createElement("span");
    about.className = "meta";
    about.textContent = chip.opens ? `${chip.where}: ${chip.opens}` : chip.where ?? "";

    const acts = document.createElement("span");
    acts.className = "acts";
    const open = document.createElement("button");
    open.className = "chip";
    open.type = "button";
    open.textContent = "Show";
    open.addEventListener("click", () =>
      busy(open, "Reading…", async () => {
        app.chip = null; // picking from the list is not a scan
        await gotChip(chip.id);
        $("s-scan").scrollIntoView({ behavior: "smooth", block: "nearest" });
      })
    );
    const drop = document.createElement("button");
    drop.className = "chip";
    drop.type = "button";
    drop.textContent = "Remove";
    // Two presses: the first asks, the second removes. Only this list is touched.
    drop.addEventListener("click", () => {
      if (drop.dataset.sure) {
        saveChips(loadChips().filter((other) => !same(other.id, chip.id)));
        renderList();
        return;
      }
      drop.dataset.sure = "1";
      drop.textContent = "Remove from list?";
      setTimeout(() => {
        delete drop.dataset.sure;
        drop.textContent = "Remove";
      }, 3000);
    });
    acts.append(open, drop);

    row.append(mark, name, id, about, acts);
    return row;
  });
  $("chip-list").replaceChildren(...rows);
}

$("list-copy").addEventListener("click", () => {
  const text = loadChips()
    .map((chip) => [chip.label, chip.id, chip.where ?? "", chip.opens ?? ""].join("\t"))
    .join("\n");
  copy(text, "List");
});

/* ---------- light and dark ---------- */

function showTheme() {
  const dark = document.documentElement.getAttribute("data-theme") === "dark";
  setText($("theme"), dark ? "Light" : "Dark"); // the button names what it switches to
}

$("theme").addEventListener("click", () => {
  const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  try {
    localStorage.setItem("seal-claim-theme", next);
  } catch {
    // private windows may refuse; the choice then lasts until the page closes
  }
  showTheme();
});
showTheme();

/* ---------- start ---------- */

async function start() {
  if (new URLSearchParams(location.search).has("practice")) await startPractice();
  const select = $("network");
  for (const net of Object.values(app.networks)) {
    select.add(new Option(net.label, net.key));
  }
  select.addEventListener("change", () => {
    chooseNetwork(select.value);
    rememberPlace();
  });
  const asked = new URLSearchParams(location.search);
  const wanted = asked.get("net") ?? memory.get("network") ?? "base";
  if (wanted && app.networks[wanted]) select.value = wanted;
  chooseNetwork(select.value);

  renderList();

  // A link that names a chip opens straight on that chip's record.
  const chip = asked.get("chip");
  if (chip && ethers.isAddress(chip) && !app.practice) {
    $("manual-id").value = chip;
    await gotChip(chip);
  }
}

start().catch(fail);
