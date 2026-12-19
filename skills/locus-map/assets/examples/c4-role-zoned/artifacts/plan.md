# Forecast Runner · C4 · Application Components

**Reader task.** Trace a snapshot from the analyst’s command to the forecasts and backtest ledger.
An engineer should also be able to find the scoring caller without following a training run.

## Plan

1. **Scope.** Use the [teaching contract](../forecast-runner-contract.json) for the application boundary and the seven Python components. The scoring gateway and formula service run outside the process.
2. **Placement.** Put the analyst above `runner.cli`. Keep `signal-core` to the left of its caller and `scoring-gw` on the right above its call to `runner.inference`. Place both stores below the application.
   The read arrow points from `runner.data` to the input export. Only the writer publishes to the output registry.
3. **Content.** Test the longest module names. For example, put `runner.workflows.train` in the name row and Python in the technology row. Attach each operation's contract lines to its arrow.
4. **Scale.** Give the branches room in a pannable [custom scene](../c4-role-zoned.mjs). The overview identifies the callers and stores. Inspect individual labels at 100%.

## Plan review

The example author traced snapshot access and publication against the contract. The two callers have different entry points.
No common main path is needed. Ready for an interactive source draft. A fixed handout would need another layout.
The build, actual readability and reader understanding remain separate checks.
