// Talking to the physical chip, through ARX's libhalo (vendor/libhalo.js, which
// puts execHaloCmdWeb and HaloGateway on the window).
//
// Each function below is one tap of the chip. The commands and the choice of
// key slot 1 follow ARX's own scripts (ers-scripts utils/scriptHelpers.ts).

import { HALO_GATEWAY } from "./networks.js";

const hex = (value) => (value.startsWith("0x") ? value : "0x" + value);

function makeChip(exec) {
  return {
    publicKey: null, // filled in by getId(); needed to look in ARX's older registry
    /** The chip's id: the address of its first key. */
    async getId() {
      const keys = await exec({ name: "get_pkeys" });
      const id = keys?.etherAddresses?.["1"];
      if (!id) throw new Error("The chip did not answer with its id.");
      this.publicKey = keys?.publicKeys?.["1"] ?? null;
      return id;
    },
    async signMessage(messageHex) {
      const result = await exec({ name: "sign", keyNo: 1, message: messageHex.replace(/^0x/, "") });
      return hex(result.signature.ether);
    },
    async signTypedData(typedData) {
      const result = await exec({ name: "sign", keyNo: 1, typedData });
      return hex(result.signature.ether);
    },
  };
}

/**
 * The usual way: the browser reads the chip itself. On a phone that is the
 * phone's own NFC. On a computer with a USB NFC reader it is the browser's
 * security-key window, which talks to the reader with no extra program.
 */
export function phoneChip(onStatus = () => {}) {
  if (typeof window.execHaloCmdWeb !== "function") {
    throw new Error("The chip library did not load.");
  }
  return makeChip((command) => window.execHaloCmdWeb(command, { statusCallback: (cause) => onStatus(cause) }));
}

/**
 * The page runs on a computer and a phone is borrowed as the scanner.
 * The phone opens a link (shown as a QR code) and the taps are relayed through
 * ARX's server. `showPairing(qrImageUrl, link)` is called once the link exists.
 */
export async function pairedPhoneChip(showPairing) {
  if (typeof window.HaloGateway !== "function") {
    throw new Error("The chip library did not load.");
  }
  const gateway = new window.HaloGateway(HALO_GATEWAY);
  const pairing = await gateway.startPairing();
  showPairing(pairing.qrCode, pairing.execURL);
  await gateway.waitConnected();
  return makeChip((command) => gateway.execHaloCmd(command));
}

/**
 * The chip lies on a USB NFC reader plugged into this computer. The page
 * reaches the reader through ARX's small helper program "HaLo Bridge"
 * (part of ARX's halo-tools), which must be running on the computer.
 * The first time, the helper asks you to allow this page; `askConsent(link)`
 * is called with the link where you say yes.
 */
export async function readerChip(askConsent) {
  if (typeof window.HaloBridge !== "function") {
    throw new Error("The chip library did not load.");
  }
  const bridge = new window.HaloBridge();
  try {
    await bridge.connect();
  } catch (error) {
    if (error?.name === "NFCBridgeConsentError") {
      askConsent(bridge.getConsentURL(window.location.origin, {}));
      throw new Error("The reader's helper program needs your OK for this page first. Use the link under the button, say yes there, then press the button again.");
    }
    throw new Error("ARX's HaLo Bridge program is not running on this computer. You probably do not need it: close this and use the “Read the chip” button with the chip on your reader.");
  }
  return makeChip((command) => bridge.execHaloCmd(command));
}
