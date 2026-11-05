// Where ARX's registry (ERS) lives on each network.
//
// Every address below was copied from ARX's own deployment records:
//   github.com/arx-research/ers-scripts, folder deployments/<network>/<Contract>.json
//   (commit acfc27c10a842451540bfda7218c45c54a767517, 18 Aug 2025)
// and then confirmed by asking the live network on 5 Nov 2026: each address
// holds contract code, and ChipRegistry.ers() / ServicesRegistry.chipRegistry()
// point at each other as listed here.

export const NETWORKS = {
  sepolia: {
    key: "sepolia",
    label: "Sepolia (test network, free)",
    chainId: 11155111,
    real: false,
    rpc: "https://ethereum-sepolia-rpc.publicnode.com",
    explorer: "https://sepolia.etherscan.io",
    chipRegistry: "0xEE9766c21E798031990b9917c3CC256a00cAC3fB",     // deployments/sepolia/ChipRegistry.json
    servicesRegistry: "0x1023796D2AB8524b1643763c88f8D0c39277ECb0", // deployments/sepolia/ServicesRegistry.json
    ersRegistry: "0x8e4CdB198796590105b8b7aFd4320554209Bc6c1",      // deployments/sepolia/ERSRegistry.json
    blockSeconds: 12,
  },
  base: {
    key: "base",
    label: "Base (the real one, costs a few cents)",
    chainId: 8453,
    real: true,
    rpc: "https://mainnet.base.org",
    explorer: "https://basescan.org",
    chipRegistry: "0xbbB1c125A8eA6feabD6524953cB4b8CD876345ED",     // deployments/base/ChipRegistry.json
    servicesRegistry: "0x4CA723223c120CE3aAe453ee9CDffB8F724FE274", // deployments/base/ServicesRegistry.json
    ersRegistry: "0xB680dD0fCA4ea30d8C2cc5F07C5087eBA5366E5e",      // deployments/base/ERSRegistry.json
    blockSeconds: 2,
  },
};

// ARX's relay that lets a computer borrow a phone as the chip scanner.
// Source: ers-scripts utils/scriptHelpers.ts, instantiateGateway().
export const HALO_GATEWAY = "wss://s1.halo-gateway.arx.org";

// The address every HaLo chip opens when tapped. Source: docs.arx.org/HaLo/params
export const ARX_TAP_DOMAIN = "https://eth.vrfy.ch/";

// ARX's OLDER registry ("ERS Alpha"), on the Optimism network. The code behind
// eth.vrfy.ch looks here FIRST, and only then in the Base registry above.
// Source: github.com/arx-research/ers-director javascript/index.js (CHIP_TABLE),
// commit 871f117. Confirmed live on 5 Nov 2026 (registryVersion "1", 98 entries).
// This tool can read it but not change it.
export const LEGACY = {
  label: "ARX's older registry (on Optimism)",
  chainId: 10,
  rpc: "https://mainnet.optimism.io",
  name: "OP Mainnet",
  explorer: "https://optimistic.etherscan.io",
  chipTable: "0xB26A49dAD928C6A045e23f00683e3ee9F65dEB23",
};
