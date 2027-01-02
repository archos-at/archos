# Docs

The code, its types, its tests and `task --list-all` are the documentation of how the system works. This directory
holds only what they cannot say.

| You need | Go to |
|---|---|
| Why something is the way it is, before you undo it | [`decisions.md`](decisions.md) |
| To operate a live environment by hand | [`deployment/`](deployment), [`observability/debug-a-failed-rollout.md`](observability/debug-a-failed-rollout.md) |
| Which database holds a table | [`database/schema.md`](database/schema.md) |
| To add a tool, a check or a hint for the agent | [`agent-tools.md`](agent-tools.md) |
| How the product should look and feel | [`design/design-language.md`](design/design-language.md) |
| To rate the app, and show a change helped | [`design/ux-scorecard.md`](design/ux-scorecard.md) |
| What we owe customers and authorities about data | [`compliance/`](compliance) |
| What a customer reads to connect their own agent | [`user-guides/connect-your-agent.md`](user-guides/connect-your-agent.md) |

A new page needs an entry in `ci/checks/check_docs.py`, so somebody asks why the code cannot say it. A measurement, a plan
or an audit goes in the pull request that acts on it.
