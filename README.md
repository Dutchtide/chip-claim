# Chip claim

A single web page for the person **holding** an object with an ARX HaLo chip in it.
With the chip in your hand you can:

1. see who the public registry says owns the chip, and which web address it opens when tapped
2. put the chip in your own name
3. choose the web address it opens

No command line, no developer account. A phone, the chip, and a wallet.

**Live page: <https://dutchtide.github.io/chip-claim/>** (free hosting on GitHub Pages; the code is this repository).

> **Status: built and tested against ARX's real registry code on a private test
> chain. Barely tried with a physical chip.** The steps that still need a
> person with a phone are listed under [Not yet checked](#not-yet-checked).

## Words used here

The page itself uses three words throughout: a chip's **link** (the web page it opens when tapped), **taking ownership** (making your wallet the chip's owner in the registry) and a **link setting** (a named entry in the registry that holds one link). Below, "address" and "setting" mean the same things.

| Word | Meaning |
|---|---|
| **Chip** | The small NFC tag inside the object, made by ARX (model: HaLo). It holds a secret key that never leaves it. |
| **Tap** | Holding the chip against the back of a phone. |
| **Registry** | A public list, kept on a blockchain, that says for every enrolled chip who owns it and where it forwards. ARX calls it ERS (Ethereum Reality Service). Nobody can edit it except by its own rules. |
| **Wallet** | An app that holds your blockchain account (MetaMask, Rainbow, Coinbase Wallet…). Your account is what the chip gets put under. |
| **Network** | Which blockchain. **Base** is where the real registry lives. **Sepolia** is a free test copy. |
| **Maker** | Whoever first enrolled the chip in the registry (ARX calls this the developer). |
| **Setting** | A named entry in the registry that holds one web address. ARX calls it a service. A chip points at one setting; many chips can share one. |
| **Lock-in** | A date before which a chip cannot be moved to a different setting. |

## How a tap reaches a web page

1. Every HaLo chip has one web address fixed inside it: `https://eth.vrfy.ch/`. That is ARX's address and this tool cannot change it. (Source: docs.arx.org/HaLo/params.)
2. ARX's server at that address looks the chip up in the registry.
3. The registry says which setting the chip points at, and the setting holds a web address.
4. The visitor's phone is passed on to that web address.

This tool changes steps 3 and 4: the owner and the address in the registry. It does not and cannot remove step 2.

### Two registries, and this tool only changes the newer one

ARX's server (its code is public: `github.com/arx-research/ers-director`) looks in **two** places, in this order:

1. An **older registry on the Optimism network** (`0xB26A49dAD928C6A045e23f00683e3ee9F65dEB23`). Chips there are grouped under one account, and the whole group forwards to that account's single web address. There is no per-chip owner, no claiming by a holder, and no per-chip address.
2. Only if the chip is not found there: the **newer registry on Base**, the one this tool reads and changes.
3. If it is in neither: ARX's own page, `boot.arx.org`.

So a chip can work perfectly when tapped and still be "not in the registry" as far as the newer registry is concerned. Many chips made before the newer registry existed are like this: they sit in a group in the older one, and the group's controlling account decides the one address they all open. **Such chips cannot be claimed or pointed one by one.** After a scan, the page checks the older registry too and says so; from a typed id it cannot, because the older registry names chips by their full public key, which only the chip gives. (The page remembers that key for chips in your list, so a later look from the list works without a rescan.)

Because the older registry is checked first, enrolling such a chip on Base as well would probably change nothing for visitors. Whether a chip can be removed from the older registry is not known; its contract source was not read.

### Changing the address in the older registry

What the page can do there is the one thing that registry allows: the account that controls a group can change the group's web address.

1. Open *No chip at hand: change the link for my group of chips* and connect the wallet that controls the group. The page asks the wallet to switch to the Optimism network. (Scanning one of the chips first and then connecting works too.)
2. The page shows what the wallet holds on Optimism and what the change costs, and says so if it is not enough.
3. Type the new address, press *Change the link*, read the before-and-after line, then press *Yes, change the link for every chip* and confirm in the wallet.

It applies to **every chip in the group at once**, immediately, with no lock-in. To undo it, set the old address again. It costs about 33,000 gas on Optimism (far below one cent at the price read on 5 Nov 2026), and the wallet needs a little ETH **on Optimism** to pay it.

## Starting it on Windows without typing commands

Double-click one of these two files in this folder:

- **Start Chip claim.bat** opens the real page.
- **Start Chip claim (practice).bat** opens practice mode.

A black window appears and your browser opens the page. Keep the black window open while you use the page; closing it stops the page. The page only needs this while it lives on your own computer. Once it is hosted online there is nothing to start.

## Try it without a chip (practice mode)

You need [Node.js](https://nodejs.org) (version 20 or newer) installed. Then, in this folder:

```bash
npm install
```

```bash
npm run demo
```

Open <http://localhost:4173/?practice>. Everything there is pretend: a copy of ARX's registry running only on your computer, a pretend chip, a pretend wallet. Press the buttons in order. Nothing is real and nothing costs money.

## Use it with a real chip

Open <https://dutchtide.github.io/chip-claim/> on the phone or computer. It is a folder of plain files (`index.html`, `src/`, `vendor/`) with no server of its own, served by GitHub Pages straight from this repository; any static web host would do.

Then:

1. **Which network.** Choose Base for a real chip.
2. **Read the chip.** Press *Read the chip*. On a phone, hold the chip to the back of the phone. On a computer with a USB NFC reader, lay the chip on the reader; the browser opens its own security-key window, and that window is the chip being read. No extra program is needed. The page shows the chip's id, its owner, the address it opens, who can edit that address, and the lock-in date.
   If that does not work, *Other ways to read a chip* offers two more:
   - *USB reader through ARX's HaLo Bridge program*: ARX's small helper program **HaLo Bridge** must be running on the computer (it is part of ARX's "halo-tools", on the releases page of `github.com/arx-research/libhalo`). The first time, the helper asks you to allow this page; the page shows the link for that.
   - *Computer without a reader: use my phone as the scanner*: scan the square with the phone's camera and tap the chip on the phone.
3. **Connect your wallet.** Approve the connection in your wallet.
4. **Put the chip in your name.** Tap the chip once more, then confirm in your wallet. Do this within a few minutes of the tap: the chip's signature expires.
5. **Choose the address it opens.** Type the web address, tap the chip, confirm twice in your wallet (once to make your setting, once to point the chip at it).
6. **Test.** Close the page and tap the chip like a visitor would.

Looking a chip up (step 2) is free and changes nothing. Steps 4 and 5 each cost a small network fee.

### Your chips: telling identical chips apart

Chips often come ten at a time and look the same. Every chip you scan is added to a list called **Your chips** and numbered (Chip 1, Chip 2, …). Type a name you will recognise over the number. Scan a chip again and the page says which one it is and lights up its row.

Each row also shows which registry the chip is in and the address it opens. **Show** opens a chip's record without scanning it again; **Remove** takes it off the list (press twice). **Copy the list** copies names, ids and addresses as text.

The list lives only in the browser you used. It is not sent anywhere, and another browser or device starts with an empty list.

### Small conveniences

- **Copy** buttons next to chip ids and account addresses, and a **View** link to the public record of an account.
- **Share this record**: the page's address carries the chip and network, so a lookup can be bookmarked or sent to someone.
- **Check again** re-reads the registry without rescanning.
- The address fields start filled with the current address, and after a change the page offers to **put the previous link back** (it fills the field; it sends nothing).
- **Enter** in a field presses that field's first button. It never presses a final "Yes".
- The page remembers your network and light or dark choice in this browser. Nothing else is stored, and nothing leaves the browser.
- **Use a different wallet** drops the connected account so you can pick another.

### What you can and cannot change

- **The owner** can be changed by whoever physically holds the chip. That includes the next person who holds it: the chip is the proof, by design.
- **The address inside your own setting** can be edited by you at any time. No tap, no waiting.
- **Which setting the chip points at** can only be changed by the chip's owner, with a tap, and only after the lock-in date. While the lock-in runs, the account that made the current setting (normally the maker) decides the address.
- After you move a chip to a new setting, the registry demands a new lock. This tool always asks for the shortest practical one, 30 minutes.

## Who can stop a holder

Read from the contract source, not from descriptions of it.

| What | Who controls it | Detail |
|---|---|---|
| Lock-in | The maker, once, when creating their project | The lock ends at *project creation time + the maker's chosen period*, capped by the registry's maximum. On Base the maximum is **10 years** (315,360,000 seconds, read from the live contract on 5 Nov 2026; ARX's deploy file notes it was 2 years before). On Sepolia it is 10 seconds. Nobody can shorten a lock once set, including ARX. The page shows the exact end date for the chip in your hand. |
| The address during lock-in | The account that made the chip's current setting | It can edit the address whenever it likes. |
| Claiming | The maker | The maker's project contract has a replaceable rule ("transfer policy") that every claim must pass. ARX's standard rule lets any holder claim. A maker can swap in a stricter rule, or use a custom contract this page cannot claim from. The page tries the claim as a free dry run first and tells you if it is refused. |
| The maximum lock-in for future projects | ARX (the registry's owner account) | Does not affect chips already enrolled. |
| The tap itself | ARX | `eth.vrfy.ch` is ARX's server. If it is down, or reads the registry differently than expected, nothing in the registry helps. This tool writes the address under the record name `contentApp`, the same name ARX's own scripts use. |
| Time limit on a tap | The registry | A chip signature is valid for 256 blocks on Base (about 8 minutes) and 5 blocks on Sepolia (about 1 minute). |

## What it costs on Base

Measured on the private test chain with ARX's real contract code. "Gas" is the unit networks charge in.

| Step | Gas |
|---|---|
| Put the chip in your name | about 121,000 |
| Make a setting | about 141,000 |
| Point the chip at it | about 93,000 |
| Edit the address of your own setting | about 38,000 |

At the Base price read on 5 Nov 2026 (0.006 gwei per gas) each step comes to well under one US cent. Base adds a small extra data fee per transaction that was not measured here; it is normally also a fraction of a cent. Prices move, so your wallet's figure at the moment of confirming is the one that counts. You need a little ETH **on Base** in your wallet.

## Does ARX already offer this?

Partly, and only for developers.

- ARX's `ers-scripts` has a command-line script to claim a chip (`transferToken`) and one to make a setting (`createService`). They need Node, yarn, an Alchemy key, a Supabase account and private keys typed into a file.
- `ers-scripts` has **no** script for moving a chip to a different setting. The registry function for it (`setNewPrimaryService`) is not called anywhere in that repository.
- No holder-facing web page was found in ARX's two ERS repositories. ARX's websites and apps were not searched exhaustively, so one may exist elsewhere.

## Where the facts come from

| Fact | Source |
|---|---|
| Registry rules | `github.com/arx-research/ers-contracts`, commit `0b595e1` (7 Oct 2024): `ChipRegistry.sol`, `ServicesRegistry.sol`, `token/PBTSimple.sol`, `project-registrars/PBTSimpleProjectRegistrar.sol` |
| Registry addresses | `github.com/arx-research/ers-scripts`, commit `acfc27c` (18 Aug 2025), `deployments/base/*.json` and `deployments/sepolia/*.json`. Listed with their file names in [`src/networks.js`](src/networks.js). Confirmed live on 5 Nov 2026: each holds contract code and they point at each other. |
| Contract code used in tests | npm package `@arx-research/ers-contracts@2.1.2`. Its interface for `ChipRegistry` and `ServicesRegistry` is identical to the one in ARX's deployment records for both networks. |
| Chip commands | `@arx-research/libhalo` 1.20.0 source, and ARX's use of it in `ers-scripts/utils/scriptHelpers.ts` |
| Tap domain | docs.arx.org/HaLo/params |

## Checking it yourself

```bash
npm run build
```

Checks that `vendor/libhalo.js` is byte-for-byte ARX's published 1.20.0 browser file and copies the pinned `ethers` library into `vendor/`. The page loads no code from any other server.

```bash
npm test
```

Runs 33 tests. They deploy ARX's real registry contracts on a private chain inside the test, enroll a chip the way a maker would, and then look it up, claim it and change its address through this tool's code. A software key stands in for the physical chip. They also call the registry directly to confirm it enforces the same rules, so the page cannot be used to get round them.

```bash
npm run test:legacy
```

Runs 4 more tests for the older registry. They need the internet: they copy the live state of Optimism into the test process and act there as the real controlling account, changing the address and setting it back. Nothing is sent to the real network.

The ownership and lock-in checks were also tested by breaking them on purpose (seven different ways, for example "everyone counts as owner", "never locked", "lock off by one second"). Each time at least two tests failed. The code was then restored and compared byte for byte.

## Not yet checked

These need a person, a phone and a chip.

1. **A real scan.** Whether the tap works from the page on Android (Chrome) and iPhone (Safari).
2. **Wallet and chip in the same phone browser.** A wallet app's built-in browser may not allow chip reading. If so, use a computer for the wallet and the phone as the scanner.
3. **The phone-as-scanner mode** for claiming and changing. (One real scan from the page has worked, on 5 Nov 2026: it read a chip and found it in the older registry. Which phone mode was used was not recorded.) It relays taps through ARX's server (`s1.halo-gateway.arx.org`).
4. **The USB reader mode.** Only checked that the page says so plainly when the helper program is not running.
5. **A real address change in the older registry.** Tested on a private copy of Optimism and, in the browser, up to the last confirmation with stand-ins for chip and wallet. Never sent for real.
6. **A real chip's entry in the newer registry.** The lookup was checked on Base and Sepolia only with ids that are not enrolled. Looking up a real chip by its id is free and safe.
7. **The whole way through on Base** with a spare chip, including whether `eth.vrfy.ch` follows the new address and how quickly.
8. **Sepolia with a physical chip.** A chip appears there only if its maker enrolled it on Sepolia, and it is not known whether `eth.vrfy.ch` reads Sepolia at all.

Do not practise on a chip that is already out in the world: on Base, a change is what visitors get.

## Files

```
index.html          the page
src/app.js          buttons and text
src/ers.js          the registry rules: look up, claim, choose address
src/chip.js         talking to the chip through ARX's library
src/mark.js         the maker's mark (not MIT, see Licence)
src/motion.js       the small pixel animations (dot flower, typed lines); the page works the same without them
src/networks.js     registry addresses and where each came from
src/abi.js          the registry functions this tool calls
vendor/             ARX's chip library and ethers, exact pinned copies
vendor/fonts/       DM Mono and Doto typefaces (open licence), so no font loads from another server
test/               the tests and the private registry they run on
scripts/            build check, local server, practice mode
```

## Licence

MIT. See [LICENSE](LICENSE). The typefaces in `vendor/fonts/` are under the SIL Open Font License.

One exception: the Dutchtide mark in `src/mark.js` is not under the MIT licence. It belongs to Dutchtide, all rights reserved, and is included only as a small signature. Please do not reuse it. `vendor/libhalo.js` is ARX's, also MIT; its notices are in `vendor/libhalo.js.LICENSE.txt`.
