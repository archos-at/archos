# Building tools for the agent

The model is capable. What holds it back is mostly what we put around it.

**Correct it in this order:** interface (the mistake cannot happen), check in code (its message names cause and fix),
running it (app, simulator, picture), sentence (only for judgment: when, why).

**Tools.** Few, general, simple. Narrow only to guard a boundary or where a test shows it helps. Check finished work, not
steps; return the specific failure; limit retries. Show real limits and what they cut off. Unattended: a way to report a
broken tool.

**Fixed text teaches concepts, never content.** Descriptions, skills and prompts say what a thing is and when it helps. No
worked examples, real names, values or counts: they go stale, and the agent can look up what is true now. Content comes
only from a tool, read at the moment of the call. Before a tool hands over a fact unasked, test whether the concept alone
makes the agent find it.

**Dense.** Every word is paid for on every call. An answer is names, values and units, without sentences around them. Leave
out what the model knows, what the person named, orders, reminders, capitals. A refusal says how to fix the call. An extra
check that fails costs its finding, never the work.

**Keep an addition only if it wins.** Whole tasks with it, without it and with the concept only, ordinary ones included, end
state judged by code. Report successes, harms, calls, tokens, time.

Sources: [Unhobbling agent harnesses](https://claude.dev/blog/unhobbling-agent-harnesses/) (Lance Martin, Anthropic, 2026);
"All Code Is Slop (Except Mine)" (Lauren Tan, AI Engineer, December 2026,
[transcript](https://sozai.app/transcript/all-code-is-slop-lauren-tan-spacexsi/)). Concepts, density and the last rule
are ours.
