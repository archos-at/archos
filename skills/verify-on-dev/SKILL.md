---
name: verify-on-dev
description: Use when verifying behaviour after a deploy, or debugging an answer or tool call.
---

# Verify on dev

Dev runs `develop` once CI on it is green and the Deploy run after it has finished; anything earlier exercises the old
commit.

1. Ask through `agent-ask` the way an architect in that office would: their words, their language, in a project. Start a
   new conversation for each attempt, so that the earlier ones do not steer it.
2. Read the turn's Langfuse trace, not only the answer: a right answer reached the wrong way is a bug.
3. Change one thing, wait for the deploy, ask again. Report what a trace showed, by its id; call the rest a guess.

## Finding the trace

`listObservations` takes `fromStartTime` and `toStartTime`, at most 14 days apart, even with a `traceId`.

- An ask: filter `sessionId` `=` the `conversationId` it returned; the turn is `chat-turn`.
- A door call: `name` `mcp.<operation>`, in trace `agent-tool-call`.
- Anything else: `traceName`. `getObservationFilterValues` lists the names in use.

Then read it whole with `traceId` and the `fields` you need, `input` and `output` among them; `["*"]` answers 502 on a
long trace. A trace lands shortly after its request, so an empty result right away means try again.

Prod's Langfuse reads only the team's own organizations, and each call carries
`{"column": "tags", "operator": "any of", "value": ["org:<id>"]}` with ids from `mcpGatewayLangfuseTraceOrgs` in
`Pulumi.prod.yaml`. Go to prod only for what dev cannot reproduce.
