# Building tools for the agent

The model is capable. Most of what holds it back is what we put around it. Read this before you add a check, a hint or
a rule to a tool, a prompt or a skill.

## Where a correction goes

Take the first that works:

1. **The interface.** Shape the tool so that the mistake cannot be made, or does no harm.
2. **A check in code.** It names the cause, not the symptom. It runs on finished work or at a boundary, not after every step.
3. **Seeing it run.** A test, a simulator, a picture of the result.
4. **A sentence.** Only for what needs judgment. Say when it applies and why.

The second time you correct the same thing, move it one level up.

## What a tool may tell the agent

- **A fact it cannot know from its own call**: what its search did not reach, what a value collides with, what was not
  read. State the fact and stop. What follows from it is the agent's decision.
- **Nothing it already knows**, and nothing about what the person asked for by name.
- **Limits as they are**: how long, how many, and what was left out because of them. A hidden limit looks like a complete
  answer.
- **No commands in an answer** ("correct this first", "ask whether"), no reminders to check again, no capital letters for
  emphasis, no fixed order of steps.

An extra check that fails or takes too long costs its own finding, never the work it was added to.

## Before you keep it

Give a live model the same few requests with and without the addition, among them one where the addition has nothing to
say. Compare the result, the calls, the questions to the person, the time and the text. Keep it only if the result gets
better. Put the numbers in the pull request.

## Sources

- [Unhobbling agent harnesses](https://claude.dev/blog/unhobbling-agent-harnesses/), Lance Martin, Anthropic, 2026. It
  measures what re-checks, reviewers, fixed steps and shouting cost.
- "All Code Is Slop (Except Mine)", Lauren Tan, AI Engineer CODE 2026
  ([summary](https://shared.btbytes.com/2026/all-code-is-slop-except-mine.html)). The order above follows it.
