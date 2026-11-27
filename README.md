# token-radar-kunoir

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/8kunoir8/token-radar-kunoir/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/8kunoir8/token-radar-kunoir/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Build the best token launch radar. It reads a sealed snapshot of every protocol and writes a web dashboard that ranks the protocols with no token yet by what their launch would be worth, each with the steps to farm it; an AI judge compares the dashboards two at a time, places go by win rate, and the 10 best share $1,325 in rewards.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

## Model (kunoir-1)

Implied value = TVL × category multiple × growth × maturity × token odds. The category multiple is the median market-cap/TVL ratio of the live-token peers in the category, shrunk toward the global median; token odds are the category's shrunk share of protocols that already have a token. Growth and maturity are kept because they improved two held-out tests on the live peers (leave-one-out median log error 0.562 vs 0.665 for a fixed 0.25 multiple; walk-forward 0.643 vs 0.719). Chain diversity was tried and dropped. See MODEL.md for the full method, the test numbers and the integrity strip.

---

<sub>Entered on [make.fun](https://make.fun/?ref=2zer828j&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
