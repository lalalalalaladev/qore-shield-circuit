import {
  signMessage,
  verifyMessage,
  type ClassicalKey,
  type MessageSignature,
  type PqKeyPair,
} from "@qorechain/qoresign";
import {
  openEvmWindowMessage,
  checkOpenEvmWindowParams,
  type OpenEvmWindowParams,
} from "@qorechain/evm/window";

export const CHAIN_ID = "qorechain-diana";

export interface SpendingPolicy {
  maxPerTxQor: number;
  dailyBudgetQor: number;
  maxRiskScore: number; // 0..100
  allowedTargets: string[];
  minCooldownSec: number;
}

export interface AgentState {
  circuitTripped: boolean;
  tripReason: string | null;
  spentTodayQor: number;
  lastTxTimestampSec: number;
  txCount: number;
  policy: SpendingPolicy;
}

export interface RiskAssessment {
  score: number;
  verdict: "ALLOW" | "TRIP_CIRCUIT";
  reasons: string[];
}

export interface OwnerCommand {
  action: "UNLOCK_CIRCUIT" | "TIGHTEN_CAP" | "ADD_TARGET";
  nonce: number;
  value?: string;
  issuedAt: string;
}

export function createInitialAgentState(allowedTargets: string[]): AgentState {
  return {
    circuitTripped: false,
    tripReason: null,
    spentTodayQor: 0,
    lastTxTimestampSec: 0,
    txCount: 0,
    policy: {
      maxPerTxQor: 0.5,
      dailyBudgetQor: 2.0,
      maxRiskScore: 55,
      allowedTargets: allowedTargets.map((a) => a.toLowerCase()),
      minCooldownSec: 10,
    },
  };
}

export function evaluateTransactionRisk(
  state: AgentState,
  tx: { to: string; amountQor: number; calldataHex?: string; nowSec?: number }
): RiskAssessment {
  const reasons: string[] = [];
  let score = 5;

  const target = tx.to.trim().toLowerCase();
  if (!state.policy.allowedTargets.includes(target)) {
    score += 45;
    reasons.push("Recipient address is outside policy allowlist (+45)");
  }

  if (tx.amountQor <= 0) {
    score += 30;
    reasons.push("Non-positive transaction value (+30)");
  } else if (tx.amountQor > state.policy.maxPerTxQor) {
    score += 40;
    reasons.push(`Amount ${tx.amountQor} QOR exceeds per-tx cap ${state.policy.maxPerTxQor} QOR (+40)`);
  } else if (tx.amountQor > state.policy.maxPerTxQor * 0.75) {
    score += 15;
    reasons.push("Amount exceeds 75% of single-tx cap (+15)");
  }

  if (state.spentTodayQor + tx.amountQor > state.policy.dailyBudgetQor) {
    score += 35;
    reasons.push("Exceeds rolling daily QOR budget (+35)");
  }

  const now = tx.nowSec ?? Math.floor(Date.now() / 1000);
  if (state.lastTxTimestampSec > 0 && now - state.lastTxTimestampSec < state.policy.minCooldownSec) {
    score += 20;
    reasons.push("Rapid burst transaction within cooldown window (+20)");
  }

  if (tx.calldataHex && tx.calldataHex !== "0x" && tx.calldataHex.length > 10) {
    score += 15;
    reasons.push("Non-empty EVM contract calldata payload (+15)");
  }

  const capped = Math.min(100, score);
  const verdict = capped > state.policy.maxRiskScore ? "TRIP_CIRCUIT" : "ALLOW";
  if (reasons.length === 0) {
    reasons.push("Target allowlisted, within per-tx & daily budget caps");
  }
  return { score: capped, verdict, reasons };
}

export function executeAgentProposal(
  state: AgentState,
  tx: { to: string; amountQor: number; calldataHex?: string; nowSec?: number }
): { nextState: AgentState; assessment: RiskAssessment; executed: boolean } {
  if (state.circuitTripped) {
    return {
      nextState: state,
      assessment: {
        score: 100,
        verdict: "TRIP_CIRCUIT",
        reasons: [`Circuit breaker already TRIPPED: ${state.tripReason ?? "Owner ML-DSA-87 unlock required"}`],
      },
      executed: false,
    };
  }

  const assessment = evaluateTransactionRisk(state, tx);
  if (assessment.verdict === "TRIP_CIRCUIT") {
    return {
      nextState: {
        ...state,
        circuitTripped: true,
        tripReason: assessment.reasons[0] ?? "Risk threshold exceeded",
      },
      assessment,
      executed: false,
    };
  }

  const now = tx.nowSec ?? Math.floor(Date.now() / 1000);
  return {
    nextState: {
      ...state,
      spentTodayQor: Number((state.spentTodayQor + tx.amountQor).toFixed(6)),
      lastTxTimestampSec: now,
      txCount: state.txCount + 1,
    },
    assessment,
    executed: true,
  };
}

export function signOwnerCommand(params: {
  command: OwnerCommand;
  ownerAddress: string;
  classicalKey: ClassicalKey;
  pqKey: Pick<PqKeyPair, "secretKey">;
}): { payload: string; signature: MessageSignature } {
  const payload = JSON.stringify(params.command);
  const signature = signMessage({
    chainId: CHAIN_ID,
    signer: params.ownerAddress,
    data: payload,
    classicalKey: params.classicalKey,
    pqKey: params.pqKey,
  });
  return { payload, signature };
}

export function applyAuthenticatedOwnerCommand(params: {
  state: AgentState;
  payload: string;
  signature: MessageSignature;
  expectedOwnerAddress: string;
  ownerPqPublicKey: Uint8Array;
}): { ok: boolean; nextState: AgentState; reason: string } {
  try {
    verifyMessage({
      chainId: CHAIN_ID,
      signer: params.expectedOwnerAddress,
      data: params.payload,
      signature: params.signature,
      pqPublicKey: params.ownerPqPublicKey,
      requirePq: true,
    });
    const cmd = JSON.parse(params.payload) as OwnerCommand;
    if (cmd.action === "UNLOCK_CIRCUIT") {
      return {
        ok: true,
        nextState: { ...params.state, circuitTripped: false, tripReason: null },
        reason: "Circuit breaker unlocked via ML-DSA-87 owner signature",
      };
    }
    if (cmd.action === "TIGHTEN_CAP" && cmd.value) {
      const cap = Number(cmd.value);
      if (!Number.isFinite(cap) || cap <= 0) {
        return { ok: false, nextState: params.state, reason: "Invalid cap value" };
      }
      return {
        ok: true,
        nextState: {
          ...params.state,
          policy: { ...params.state.policy, maxPerTxQor: cap },
        },
        reason: `Per-tx cap tightened to ${cap} QOR`,
      };
    }
    if (cmd.action === "ADD_TARGET" && cmd.value) {
      const target = cmd.value.trim().toLowerCase();
      if (!params.state.policy.allowedTargets.includes(target)) {
        return {
          ok: true,
          nextState: {
            ...params.state,
            policy: {
              ...params.state.policy,
              allowedTargets: [...params.state.policy.allowedTargets, target],
            },
          },
          reason: `Added ${target} to allowlist`,
        };
      }
      return { ok: true, nextState: params.state, reason: "Target already allowlisted" };
    }
    return { ok: false, nextState: params.state, reason: "Unknown owner command" };
  } catch (err) {
    return {
      ok: false,
      nextState: params.state,
      reason: err instanceof Error ? err.message : String(err),
    };
  }
}

export function buildAgentEvmWindow(params: OpenEvmWindowParams) {
  checkOpenEvmWindowParams(params);
  return openEvmWindowMessage(params);
}
