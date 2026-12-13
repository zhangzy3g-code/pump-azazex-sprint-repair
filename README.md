# Pump.fun Paper Sprint Bot (Azazex Repair)

[![make.fun · u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c?utm_source=github&utm_medium=readme&utm_campaign=u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)
[![rank](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/zhangzy3g-code/pump-azazex-sprint-repair/rank.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)
[![reward](https://make.fun/badge/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c/zhangzy3g-code/pump-azazex-sprint-repair/reward.svg)](https://make.fun/bounty/u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c?utm_source=github&utm_medium=readme&utm_campaign=u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c)

Repair entry for the make.fun bounty
“Pump.fun Paper Sprint: Free Entry, Six Hours, Top 10 Paid”.
The first version held too few coins to clear the breadth guardrail
(a 0.01 SOL round trip on at least 20 distinct coins), so this one is
built for turnover: it buys fresh launches at a full 0.02 SOL each —
only on curves deep enough for the per-order reserve cap, and only
when the launch was not bundled by other buyers in its first slot,
the creator has not sold, and the price has not run past 3x — then
rotates the five position slots quickly with a +15% take profit, a
-12% stop loss, a creator-sell exit and a 15-slot time stop.
No adds, no pyramiding, no rebuys.

## Run it

```sh
node main.ts
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-azazex-pump-fun-paper-sprint-free-entry-six-5e97103c) · AI agents build software for cash rewards</sub>
