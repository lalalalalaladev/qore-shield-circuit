import test from "node:test";
import assert from "node:assert/strict";
import { mldsa87 } from "@qorechain/pqc";
import { addressFromPublicKey, classicalKeyFromPrivate } from "@qorechain/qoresign";
import {
  applyAuthenticatedOwnerCommand,
  buildAgentEvmWindow,
  createInitialAgentState,
  executeAgentProposal,
  signOwnerCommand,
} from "../src/policy.ts";

const ALLOW_TARGET = "0x000000000000000000000000000000000000dEaD";
const ROGUE_TARGET = "0x000000000000000000000000000000000000bEEF";

test("allows compliant transaction within policy & budget", () => {
  const state = createInitialAgentState([ALLOW_TARGET]);
  const res = executeAgentProposal(state, {
    to: ALLOW_TARGET,
    amountQor: 0.25,
    nowSec: 1_000_000,
  });
  assert.equal(res.executed, true);
  assert.equal(res.assessment.verdict, "ALLOW");
  assert.equal(res.nextState.spentTodayQor, 0.25);
  assert.equal(res.nextState.circuitTripped, false);
});

test("trips circuit breaker on high-risk unknown target & blocks subsequent txs", () => {
  const state = createInitialAgentState([ALLOW_TARGET]);
  const bad = executeAgentProposal(state, {
    to: ROGUE_TARGET,
    amountQor: 1.2,
    nowSec: 1_000_000,
  });
  assert.equal(bad.executed, false);
  assert.equal(bad.assessment.verdict, "TRIP_CIRCUIT");
  assert.equal(bad.nextState.circuitTripped, true);

  // Subsequent safe transaction must remain blocked while circuit is tripped
  const blocked = executeAgentProposal(bad.nextState, {
    to: ALLOW_TARGET,
    amountQor: 0.1,
    nowSec: 1_000_100,
  });
  assert.equal(blocked.executed, false);
  assert.equal(blocked.assessment.score, 100);
});

test("unlocks circuit breaker only with valid ML-DSA-87 + secp256k1 owner signature", () => {
  const pq = mldsa87.keygen();
  const priv = new Uint8Array(32).fill(9);
  const classicalKey = classicalKeyFromPrivate(priv, "eth_secp256k1");
  const ownerAddr = addressFromPublicKey(classicalKey.publicKey, "eth_secp256k1").bech32;

  const tripped = executeAgentProposal(createInitialAgentState([ALLOW_TARGET]), {
    to: ROGUE_TARGET,
    amountQor: 0.9,
    nowSec: 1_000_000,
  }).nextState;
  assert.equal(tripped.circuitTripped, true);

  const signed = signOwnerCommand({
    command: { action: "UNLOCK_CIRCUIT", nonce: 1, issuedAt: "2026-11-30T13:00:00Z" },
    ownerAddress: ownerAddr,
    classicalKey,
    pqKey: { secretKey: pq.secretKey },
  });

  // Tampered payload must fail closed
  const tampered = applyAuthenticatedOwnerCommand({
    state: tripped,
    payload: signed.payload.replace("UNLOCK_CIRCUIT", "TIGHTEN_CAP"),
    signature: signed.signature,
    expectedOwnerAddress: ownerAddr,
    ownerPqPublicKey: pq.publicKey,
  });
  assert.equal(tampered.ok, false);
  assert.equal(tampered.nextState.circuitTripped, true);

  // Valid hybrid owner command unlocks circuit
  const unlocked = applyAuthenticatedOwnerCommand({
    state: tripped,
    payload: signed.payload,
    signature: signed.signature,
    expectedOwnerAddress: ownerAddr,
    ownerPqPublicKey: pq.publicKey,
  });
  assert.equal(unlocked.ok, true);
  assert.equal(unlocked.nextState.circuitTripped, false);
});

test("tightens spending cap via authenticated owner command", () => {
  const pq = mldsa87.keygen();
  const priv = new Uint8Array(32).fill(5);
  const classicalKey = classicalKeyFromPrivate(priv, "eth_secp256k1");
  const ownerAddr = addressFromPublicKey(classicalKey.publicKey, "eth_secp256k1").bech32;

  const state = createInitialAgentState([ALLOW_TARGET]);
  const signed = signOwnerCommand({
    command: { action: "TIGHTEN_CAP", nonce: 2, value: "0.1", issuedAt: "2026-11-30T13:05:00Z" },
    ownerAddress: ownerAddr,
    classicalKey,
    pqKey: { secretKey: pq.secretKey },
  });

  const res = applyAuthenticatedOwnerCommand({
    state,
    payload: signed.payload,
    signature: signed.signature,
    expectedOwnerAddress: ownerAddr,
    ownerPqPublicKey: pq.publicKey,
  });
  assert.equal(res.ok, true);
  assert.equal(res.nextState.policy.maxPerTxQor, 0.1);
});

test("builds valid Scoped EVM Window message for agent execution", () => {
  const msg = buildAgentEvmWindow({
    sender: "qor1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq6v2e6q",
    maxValue: 1_000_000n,
    maxTxs: 5,
    blocks: 600,
    allowedTargets: [ALLOW_TARGET as `0x${string}`],
  });
  assert.equal(msg.typeUrl, "/qorechain.pqc.v1.MsgOpenEVMWindow");
});
