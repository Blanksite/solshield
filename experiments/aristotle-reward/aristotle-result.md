# Aristotle verification of the staking payout decision

[Aristotle project](https://aristotle.harmonic.fun/projects/52820b7b-084f-46cf-bd37-321d3516abcc)

Submitted on December 7, 2026 in one task. The prompt included the Rust declaration of `Evidence`, the body of `verified_reward`, the five properties in [REQUIREMENTS.md](model/REQUIREMENTS.md), and the Kamino example. The code was submitted as text.

The run completed using 71 Aristotle credits. The properties panel recorded seven results as **Proved**, with zero refuted or unresolved. Aristotle reported safety and termination separately for the fifth requirement.

| Requirement | Result |
| --- | --- |
| P1 | A missing harvest, account or asset match rejects the payout for every balance. |
| P2 | An accepted positive reward equals both the direct transfer and the recipient's net gain. |
| P3 | The vault debit equals the reported reward plus the treasury fee. |
| P4 | Every matching input with a positive, fully reconciled payout is accepted. |
| P5, safety | For every input the function has no undefined behavior or panic and preserves its input. |
| P5, termination | The function and the library calls it uses have no infinite execution. |
| Kamino positive control | The supplied balances produce `Some(23045016)` in USDC base units. |

Aristotle checked the Rust decision function and the bodies of its library calls. Its public contract language describes returning calls, so the separate termination result is stated in prose in the properties table. The proof assumes the caller has correctly classified the instruction, accounts, asset and transfer totals. The TypeScript decoder was checked independently on [12 local cases](local-results.md).
