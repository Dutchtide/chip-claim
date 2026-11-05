// Puts the two outside libraries into vendor/ and checks they are the exact
// files we expect, so the page never loads code from someone else's server.
//
//   vendor/libhalo.js     ARX's library for talking to the chip. This is ARX's
//                         own browser build, downloaded once from
//                         https://github.com/arx-research/libhalo/releases/download/libhalo-v1.20.0/libhalo.js
//                         and kept in this repo. The fingerprint below is the
//                         one GitHub lists for that file.
//   vendor/ethers.min.js  Talks to the wallet and the network. Copied from the
//                         exact version pinned in package.json.
//
// Run with: npm run build

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, copyFileSync } from "node:fs";

const LIBHALO_VERSION = "1.20.0";
const LIBHALO_SHA256 = "e47f0181e501a489bd76d376e564228bcf2baf37a5a8f581913dff10f7576148";

const version = (name) => JSON.parse(readFileSync(`node_modules/${name}/package.json`, "utf8")).version;
const sha256 = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

const found = sha256("vendor/libhalo.js");
if (found !== LIBHALO_SHA256) {
  console.error(`vendor/libhalo.js is not ARX's libhalo ${LIBHALO_VERSION} build.\n  expected ${LIBHALO_SHA256}\n  found    ${found}`);
  process.exit(1);
}

copyFileSync("node_modules/ethers/dist/ethers.min.js", "vendor/ethers.min.js");

const manifest = {
  note: "Written by scripts/build.mjs. Do not edit by hand.",
  files: {
    "libhalo.js": {
      package: "@arx-research/libhalo",
      version: LIBHALO_VERSION,
      source: `https://github.com/arx-research/libhalo/releases/download/libhalo-v${LIBHALO_VERSION}/libhalo.js`,
      sha256: found,
    },
    "ethers.min.js": { package: "ethers", version: version("ethers"), source: "npm, dist/ethers.min.js", sha256: sha256("vendor/ethers.min.js") },
  },
};
writeFileSync("vendor/VERSIONS.json", JSON.stringify(manifest, null, 2) + "\n");

// Make sure the tool's own code still loads.
await import("../src/ers.js");
await import("../src/networks.js");

for (const [file, info] of Object.entries(manifest.files)) {
  console.log(`vendor/${file}  ${info.package}@${info.version}  sha256 ${info.sha256.slice(0, 16)}…`);
}
console.log("Build finished.");
