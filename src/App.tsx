import { useState } from "react";
import {
  ConnectButton,
  PqcStatusBadge,
  QuantumSafeBadge,
  useAccount,
  useBalance,
} from "@qorechain/react";
import { mldsa87 } from "@qorechain/pqc";
import { addressFromPublicKey, classicalKeyFromPrivate } from "@qorechain/qoresign";
import {
  applyAuthenticatedOwnerCommand,
  createInitialAgentState,
  executeAgentProposal,
  signOwnerCommand,
  type AgentState,
  type RiskAssessment,
} from "./policy";

const ALLOW_TARGET = "0x000000000000000000000000000000000000dEaD";
const ROGUE_TARGET = "0x000000000000000000000000000000000000bEEF";

export default function App() {
  const { address, isConnected } = useAccount();
  const { data: balanceCoin } = useBalance(address, { denom: "uqor" });
  const balanceText = balanceCoin
    ? `${(Number(balanceCoin.amount) / 1_000_000).toFixed(4)} QOR`
    : undefined;

  const [agentState, setAgentState] = useState<AgentState>(() =>
    createInitialAgentState([ALLOW_TARGET])
  );
  const [targetAddr, setTargetAddr] = useState(ALLOW_TARGET);
  const [amountQor, setAmountQor] = useState("0.2");
  const [calldataHex, setCalldataHex] = useState("0x");
  const [lastAssessment, setLastAssessment] = useState<RiskAssessment | null>(null);
  const [ownerLog, setOwnerLog] = useState<string>(
    "Owner ML-DSA-87 + secp256k1 keypair ready for authenticated circuit control."
  );

  // Deterministic demo owner identity for interactive browser verification
  const [ownerIdentity] = useState(() => {
    const pq = mldsa87.keygen();
    const priv = new Uint8Array(32).fill(9);
    const classicalKey = classicalKeyFromPrivate(priv, "eth_secp256k1");
    const ownerAddr = addressFromPublicKey(classicalKey.publicKey, "eth_secp256k1").bech32;
    return { pq, classicalKey, ownerAddr };
  });

  const handleProposeTx = () => {
    const res = executeAgentProposal(agentState, {
      to: targetAddr,
      amountQor: Number(amountQor) || 0,
      calldataHex,
    });
    setAgentState(res.nextState);
    setLastAssessment(res.assessment);
  };

  const handleSimulateAttack = () => {
    setTargetAddr(ROGUE_TARGET);
    setAmountQor("1.2");
    const res = executeAgentProposal(agentState, {
      to: ROGUE_TARGET,
      amountQor: 1.2,
      calldataHex: "0xa9059cbb00000000",
    });
    setAgentState(res.nextState);
    setLastAssessment(res.assessment);
  };

  const handleOwnerUnlock = () => {
    const signed = signOwnerCommand({
      command: {
        action: "UNLOCK_CIRCUIT",
        nonce: agentState.txCount + 1,
        issuedAt: new Date().toISOString(),
      },
      ownerAddress: ownerIdentity.ownerAddr,
      classicalKey: ownerIdentity.classicalKey,
      pqKey: { secretKey: ownerIdentity.pq.secretKey },
    });
    const applied = applyAuthenticatedOwnerCommand({
      state: agentState,
      payload: signed.payload,
      signature: signed.signature,
      expectedOwnerAddress: ownerIdentity.ownerAddr,
      ownerPqPublicKey: ownerIdentity.pq.publicKey,
    });
    setAgentState(applied.nextState);
    setOwnerLog(`${applied.reason} (signer=${ownerIdentity.ownerAddr})`);
  };

  return (
    <div className="shell">
      <header className="header">
        <div className="title-wrap">
          <div className="badge-icon">AC</div>
          <div>
            <h1>QoreShield Auto-Circuit</h1>
            <p className="sub">
              Post-Quantum AI Risk Scoring &amp; Circuit-Breaker Agent · Scoped EVM Window · ML-DSA-87 Override
            </p>
          </div>
        </div>
        <div className="wallet">
          <PqcStatusBadge />
          <QuantumSafeBadge />
          {isConnected && balanceText && <span className="pill">{balanceText}</span>}
          <ConnectButton />
        </div>
      </header>

      <div className={`circuit-banner ${agentState.circuitTripped ? "tripped" : "armed"}`}>
        <div>
          <strong>
            CIRCUIT STATUS: {agentState.circuitTripped ? "TRIPPED (LOCKED)" : "ARMED (ACTIVE)"}
          </strong>
          <span>
            Spent Today: {agentState.spentTodayQor} / {agentState.policy.dailyBudgetQor} QOR · Per-Tx Cap:{" "}
            {agentState.policy.maxPerTxQor} QOR · Max Risk Score: {agentState.policy.maxRiskScore}/100
          </span>
        </div>
        {agentState.tripReason && <span className="trip-reason">Reason: {agentState.tripReason}</span>}
      </div>

      <section className="grid">
        <div className="panel">
          <h2>1. Autonomous Agent Tx Proposal &amp; Risk Gate</h2>
          <label>
            Target EVM Address (Allowlisted: <code>{ALLOW_TARGET}</code>)
            <input value={targetAddr} onChange={(e) => setTargetAddr(e.target.value)} />
          </label>
          <label>
            Transfer Amount (QOR)
            <input value={amountQor} onChange={(e) => setAmountQor(e.target.value)} />
          </label>
          <label>
            Calldata (Hex)
            <input value={calldataHex} onChange={(e) => setCalldataHex(e.target.value)} />
          </label>
          <div className="btn-row">
            <button className="btn-primary" onClick={handleProposeTx}>
              Evaluate &amp; Execute Tx
            </button>
            <button className="btn-danger" onClick={handleSimulateAttack}>
              Simulate Rogue Drain (Trip Circuit)
            </button>
          </div>

          {lastAssessment && (
            <div className={`result-card ${lastAssessment.verdict === "ALLOW" ? "ok" : "err"}`}>
              <div className="score-line">
                <strong>Verdict: {lastAssessment.verdict}</strong>
                <span>Risk Score: {lastAssessment.score} / 100</span>
              </div>
              <ul>
                {lastAssessment.reasons.map((r, i) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        <div className="panel">
          <h2>2. ML-DSA-87 Authenticated Owner Console</h2>
          <p className="muted">
            Once the AI Risk Gate trips the circuit, classical keys alone cannot resume spending. Only a
            hybrid <code>secp256k1 + ML-DSA-87</code> owner command can unlock or tighten policy.
          </p>
          <div className="kv">
            <div>
              <strong>Owner Account:</strong> <code>{ownerIdentity.ownerAddr}</code>
            </div>
            <div>
              <strong>Scoped EVM Window Targets:</strong>{" "}
              <code>{agentState.policy.allowedTargets.join(", ")}</code>
            </div>
            <div>
              <strong>Successful Txs in Epoch:</strong> {agentState.txCount}
            </div>
          </div>
          <button
            className="btn-secondary"
            disabled={!agentState.circuitTripped}
            onClick={handleOwnerUnlock}
          >
            Sign ML-DSA-87 UNLOCK_CIRCUIT Command
          </button>
          <div className="log-box">{ownerLog}</div>
        </div>
      </section>
    </div>
  );
}
