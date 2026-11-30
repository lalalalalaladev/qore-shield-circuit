# QoreShield Auto-Circuit

Autonomous Post-Quantum AI Risk Scoring & Circuit-Breaker Agent built on **QoreChain (`qorechain-diana`)** for the **Post-Quantum AI Agents** track (and **Best AI-Native Build**).

## Why QoreShield Auto-Circuit?

Static spending limits alone cannot stop an autonomous agent from draining funds across multiple small transactions or interacting with an unverified contract. **QoreShield Auto-Circuit** combines three defense layers:

1. **Scoped EVM Window (`@qorechain/evm/window`)**: Native-lane `MsgOpenEvmWindow` enforces hard `maxTxs`, `maxValue` (`uqor`), `blocks`, and `allowedTargets` limits on-chain.
2. **Real-Time Risk Scoring & Automatic Circuit Breaker (`src/policy.ts`)**: Evaluates every proposed transaction (target allowlist, single-tx cap, rolling daily budget, cooldown burst detection, calldata inspection). Any score above threshold (`> 55/100`) trips the circuit breaker (`TRIPPED`) and halts all agent execution.
3. **ML-DSA-87 Authenticated Owner Override (`@qorechain/qoresign`)**: Even if the agent's classical key is compromised, only a hybrid `secp256k1 + ML-DSA-87` signed owner command (`UNLOCK_CIRCUIT`, `TIGHTEN_CAP`, `ADD_TARGET`) can re-arm or update the agent.

## Kits & Libraries Used

- `@qorechain/evm` (`0.14.0`) — Scoped EVM Window (`openEvmWindowMessage`, `checkOpenEvmWindowParams`)
- `@qorechain/qoresign` (`0.2.0`) — Hybrid `secp256k1 + ML-DSA-87` authenticated owner messaging (`signMessage`, `verifyMessage`)
- `@qorechain/pqc` (`0.2.3`) — ML-DSA-87 key generation
- `@qorechain/sdk` (`0.14.0`) & `@qorechain/react` (`0.14.0`) — QoreChain testnet provider & QoreX wallet hooks

## Run & Test

```bash
npm install
npm test
npm run build
```

## Author & Testnet Identity

- **GitHub**: `@lalalalalaladev`
- **QoreChain Testnet Wallet**: `qor147w6st206ypnr39ggxmduqc62pzn3mq8tzt0c6`

## License

MIT — see [LICENSE](./LICENSE).
