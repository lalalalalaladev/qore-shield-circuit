/**
 * Live testnet runner for QoreShield Auto-Circuit:
 * 1. Opens a Scoped EVM Window on qorechain-diana (/qorechain.pqc.v1.MsgOpenEVMWindow)
 * 2. Evaluates a compliant tx (ALLOW) and a rogue drain tx (TRIP_CIRCUIT)
 * 3. Signs an ML-DSA-87 + secp256k1 owner UNLOCK_CIRCUIT command
 *
 * Usage:
 *   QORE_MNEMONIC="word1 word2 ..." npm run agent:demo
 */
import {
  createClient,
  EthNativeSigner,
  deriveUnifiedAccount,
  fetchEvmWindow,
  getJson,
} from "@qorechain/sdk";
import { StargateClient } from "@cosmjs/stargate";
import { mldsa87 } from "@qorechain/pqc";
import { classicalKeyFromPrivate } from "@qorechain/qoresign";
import {
  applyAuthenticatedOwnerCommand,
  buildAgentEvmWindow,
  createInitialAgentState,
  executeAgentProposal,
  signOwnerCommand,
} from "../src/policy.ts";

const ALLOW_TARGET = "0x000000000000000000000000000000000000dEaD";
const ROGUE_TARGET = "0x000000000000000000000000000000000000bEEF";

async function main() {
  const mnemonic = process.env.QORE_MNEMONIC;
  if (!mnemonic) {
    console.error("Set QORE_MNEMONIC in your environment.");
    process.exit(1);
  }

  const sdk = createClient({
    network: "testnet",
    endpoints: {
      rpc: "https://rpc-testnet.qore.host",
      rest: "https://api-testnet.qore.host",
      evmRpc: "https://evm-testnet.qore.host",
    },
  });
  // The QoreX wallet is a unified eth-native account (60' path, keccak address):
  // cosmjs's standard signer derives the wrong (118'/ripemd160) address, so use
  // the SDK's EthNativeSigner, which signs eth_secp256k1 + hybrid (ML-DSA-87).
  const acc = await deriveUnifiedAccount(mnemonic);
  const address = acc.cosmos;
  const transport = await StargateClient.connect(sdk.network.endpoints.rpc);
  const chainId = await transport.getChainId();
  const auth = (await getJson(
    `https://api-testnet.qore.host/cosmos/auth/v1beta1/accounts/${address}`,
  )) as { account: { account_number: string; sequence: string } };
  const accountNumber = BigInt(auth.account.account_number);
  const sequence = BigInt(auth.account.sequence);
  const signer = new EthNativeSigner(acc, {
    rest: "https://api-testnet.qore.host",
  });
  const fee = { amount: [{ denom: "uqor", amount: "45000" }], gas: "300000" };
  console.log("Agent Owner Account:", address);
  if (address !== "qor147w6st206ypnr39ggxmduqc62pzn3mq8tzt0c6") {
    console.error(
      "Derived address does not match the expected QoreX wallet; aborting before broadcast.",
    );
    process.exit(1);
  }

  const windowMsg = buildAgentEvmWindow({
    sender: address,
    maxValue: 500_000n,
    maxTxs: 3,
    blocks: 300,
    allowedTargets: [ALLOW_TARGET as `0x${string}`],
  });

  // Skip re-broadcast if a live window is already open (idempotent re-runs).
  const existing = await fetchEvmWindow({
    rest: "https://api-testnet.qore.host",
    address,
  });
  if (existing.found && existing.live) {
    console.log("Scoped EVM window already live, skipping broadcast.");
  } else {
    const winRes = await signer.signAndBroadcast(transport, {
      accountNumber,
      sequence,
      chainId,
      messages: [windowMsg],
      fee,
      memo: "QoreShield Auto-Circuit: Open Scoped EVM Window",
    });
    console.log("Scoped EVM Window txHash:", winRes.transactionHash, "code:", winRes.code);
  }

  let state = createInitialAgentState([ALLOW_TARGET]);
  const safe = executeAgentProposal(state, { to: ALLOW_TARGET, amountQor: 0.2 });
  state = safe.nextState;
  console.log("Safe proposal:", safe.assessment.verdict, "score:", safe.assessment.score);

  const rogue = executeAgentProposal(state, { to: ROGUE_TARGET, amountQor: 1.5 });
  state = rogue.nextState;
  console.log("Rogue proposal:", rogue.assessment.verdict, "tripped:", state.circuitTripped);

  const pq = mldsa87.keygen();
  // The owner command must be signed with the wallet's real classical key
  // (a dummy key fails qoresign's ADDRESS_MISMATCH check).
  const classicalKey = classicalKeyFromPrivate(
    Uint8Array.from(Buffer.from(acc.privateKey.slice(2), "hex")),
    "eth_secp256k1",
  );
  const cmd = signOwnerCommand({
    command: { action: "UNLOCK_CIRCUIT", nonce: 1, issuedAt: new Date().toISOString() },
    ownerAddress: address,
    classicalKey,
    pqKey: { secretKey: pq.secretKey },
  });
  const unlocked = applyAuthenticatedOwnerCommand({
    state,
    payload: cmd.payload,
    signature: cmd.signature,
    expectedOwnerAddress: address,
    ownerPqPublicKey: pq.publicKey,
  });
  console.log("Owner ML-DSA-87 unlock:", unlocked.ok, "tripped:", unlocked.nextState.circuitTripped);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
