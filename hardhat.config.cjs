// Only used by the tests: gives them a private, in-memory blockchain.
// Nothing here talks to a real network.
module.exports = {
  solidity: "0.8.24",
  networks: { hardhat: { chainId: 31337, allowUnlimitedContractSize: true } },
};
