// Practice mode: the page, plus a pretend registry and a pretend chip, all on
// this computer. Nothing here is real and nothing costs money.
// Run with: npm run demo   then open http://localhost:4173/?practice

import { createServer } from "node:http";
import hre from "hardhat";
import { ethers } from "ethers";
import { serveFile } from "./serve.mjs";
import { deployRegistry } from "../test/fixture.mjs";

// A throwaway key that plays the chip. It only exists on the practice chain.
const chipWallet = new ethers.Wallet(ethers.id("seal-claim practice chip"));
const registry = await deployRegistry({ lockinSeconds: 600, chipWallet });

const practice = {
  net: { ...registry.net, key: "practice", label: "Practice (pretend, on this computer)", real: false, rpc: "/rpc", explorer: null, blockSeconds: 1 },
  chipKey: chipWallet.privateKey,
  chipId: chipWallet.address,
  holder: registry.holder.address,
};

function readBody(request) {
  return new Promise((done) => {
    let text = "";
    request.on("data", (part) => (text += part));
    request.on("end", () => done(text));
  });
}

async function answer(call) {
  try {
    return { jsonrpc: "2.0", id: call.id, result: await hre.network.provider.request({ method: call.method, params: call.params ?? [] }) };
  } catch (error) {
    return { jsonrpc: "2.0", id: call.id, error: { code: error.code ?? -32000, message: error.message, data: error.data } };
  }
}

const port = Number(process.env.PORT ?? 4173);
createServer(async (request, response) => {
  if (request.method === "POST" && request.url === "/rpc") {
    const calls = JSON.parse(await readBody(request));
    const result = Array.isArray(calls) ? await Promise.all(calls.map(answer)) : await answer(calls);
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(result));
  } else if (request.url === "/practice.json") {
    response.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" }).end(JSON.stringify(practice));
  } else {
    await serveFile(request, response);
  }
}).listen(port, "127.0.0.1", () => console.log(`Practice mode is at http://localhost:${port}/?practice`));
