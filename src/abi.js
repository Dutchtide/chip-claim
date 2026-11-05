// The handful of registry functions this tool calls, written out by hand from
// the contract source in github.com/arx-research/ers-contracts
// (commit 0b595e164eb43868a1ba73d2662dc85c07b07556). The tests deploy ARX's
// published contracts and call them through these exact lines, so a typo here
// fails the tests.

export const CHIP_REGISTRY_ABI = [
  "function chipEnrollments(address chipId) view returns (bytes32 nameHash, address projectRegistrar, bytes32 manufacturerEnrollmentId, bool chipEnrolled)",
  "function ownerOf(address chipId) view returns (address)",
  "function node(address chipId) view returns (bytes32)",
  "function ers() view returns (address)",
  "function maxLockinPeriod() view returns (uint256)",
];

export const ERS_REGISTRY_ABI = [
  "function getResolver(bytes32 node) view returns (address)",
];

export const SERVICES_REGISTRY_ABI = [
  "function chipServices(address chipId) view returns (bytes32 primaryService, uint256 serviceTimelock)",
  "function enrolledServices(address chipId, bytes32 serviceId) view returns (bool)",
  "function getServiceInfo(bytes32 serviceId) view returns (tuple(address owner, bytes32[] recordTypes))",
  "function getServiceContent(address chipId, bytes32 serviceId) view returns (tuple(bytes32 recordType, bytes content)[])",
  "function serviceRecords(bytes32 serviceId, bytes32 recordType) view returns (bool enabled, bool appendId, bytes content)",
  "function maxBlockWindow() view returns (uint256)",
  "function createService(bytes32 serviceId, tuple(bytes32 recordType, bytes content, bool appendId)[] serviceRecords)",
  "function editServiceRecords(bytes32 serviceId, tuple(bytes32 recordType, bytes content, bool appendId)[] serviceRecords)",
  "function setNewPrimaryService(address chipId, bytes32 serviceId, uint256 newTimelock, uint256 commitBlock, bytes signature)",
];

// A chip's "project registrar" is the contract its maker enrolled it through.
// ARX's standard one (PBTSimpleProjectRegistrar) has these. A maker may have
// used a different contract, so every call to these is treated as optional.
export const PROJECT_REGISTRAR_ABI = [
  "function transferToken(address to, address chipId, bytes signatureFromChip, uint256 blockNumberUsedInSig, bool useSafeTransfer, bytes payload) returns (uint256)",
  "function maxBlockWindow() view returns (uint256)",
  "function transferPolicy() view returns (address)",
  "function owner() view returns (address)",
];

// ARX's older registry. Chips are grouped under one account (ARX calls it a
// TSM) and every chip in the group forwards to that account's one address.
export const LEGACY_CHIP_TABLE_ABI = [
  "function chipExists(bytes32 chipId) view returns (bool)",
  "function chipUri(bytes32 chipId) view returns (string)",
  "function chipTSM(bytes32 chipId) view returns (address)",
  "function tsmUri(address tsmAddress) view returns (string)",
  "function tsmSetUri(string uri)",
];
