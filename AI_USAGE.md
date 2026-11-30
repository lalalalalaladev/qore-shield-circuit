# AI Usage & Agent Engineering Notes (`Best AI-Native Build`)

## How AI Was Used in Building QoreShield Auto-Circuit

1. **Threat Modeling & Policy Design**: AI assisted in mapping the QoreChain Post-Quantum AI Agents rubric (Scoped EVM Windows, Smart-Account Spending Rules, Authenticated Owner Messaging) into a deterministic, fail-closed Circuit Breaker state machine (`src/policy.ts`).
2. **Risk Scoring Heuristics**: Designed multi-signal transaction risk scoring (allowlist verification, cap ratio, rolling budget, burst cooldown, calldata presence) that triggers `TRIP_CIRCUIT` before unsafe transactions are signed or broadcast.
3. **Automated Verification**: Generated and verified the 5-test suite (`test/circuit.test.ts`) covering safe execution, automatic circuit tripping, tamper-evident ML-DSA-87 owner unlock, policy tightening, and `MsgOpenEvmWindow` construction.
4. **Human Oversight**: All cryptographic boundaries (`requirePq: true` in `verifyMessage`, strict allowlist defaults, and live testnet execution) were manually reviewed and verified against `@qorechain/qoresign` and `@qorechain/evm` type definitions.
