# Building tools for the agent

The model is capable. Most of what holds it back is what we put around it. Read this before you add a check, a hint or
a rule to a tool, a prompt or a skill.

## Where a correction goes

Whenever you correct the agent, take the first that works:

1. **The interface.** Shape the tool so that the mistake cannot be made, or does no harm.
2. **A check in code**: a type, a lint rule, a test. Its message names the cause and how to fix it.
3. **Seeing it run.** The app, a simulator, a picture of the result.
4. **A sentence.** Only for what needs judgment. Say when it applies and why.

## The tools themselves

- A general tool with a simple interface beats several narrow ones that overlap. Keep a narrow one that guards a boundary
  or has proved useful in a test.
- Check finished work, not every step. Send back the specific failure, and limit the retries.
- Show the real limits in time, number and size, and what was left out because of them. A hidden limit looks like a
  complete answer, and one that is too small makes the agent give up.
- Where nobody watches, give the agent a way to report a broken tool or a missing file.

## What an answer may tell the agent

These are our own rules, drawn from the sources below and from our tests:

- State a fact the agent cannot know from its own call: what its search did not reach, what a value collides with. What
  follows from it is the agent's decision.
- Leave out what it already knows, and remarks about what the person asked for by name.
- No orders ("ask whether", "say this first"), no reminders to check again, no capital letters for emphasis. A refusal is
  different: it says how to fix the call.
- An extra check that fails or takes too long costs its own finding, never the work it was added to.

## Before you keep it

Give a live model the same few requests with and without the addition, among them one where the addition has nothing to
say. Compare the result, the calls, the questions to the person, the time and the text. Keep it only if the result gets
better. Put the numbers in the pull request.

## Sources

- [Unhobbling agent harnesses](https://claude.dev/blog/unhobbling-agent-harnesses/), Lance Martin, Anthropic, 2026. In its
  small benchmark, looking everything up again cost 23% more, a reviewer on every tool call 89% and forced delegation 55%,
  the first two without better results.
- "All Code Is Slop (Except Mine)", Lauren Tan, AI Engineer CODE 2026
  ([transcript](https://sozai.app/transcript/all-code-is-slop-lauren-tan-spacexsi/)). The order above follows it.
