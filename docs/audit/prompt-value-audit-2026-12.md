# The chat agent's system prompt, rewritten: value audit, 2026-12

`packages/agent/src/agent/core/prompts/chat_static_deep.md` was rewritten from
scratch on 2026-12-01. This record lists every line of the new prompt with the
reason it passes the value test, what the rewrite cut and what it added. It
succeeds [`prompt-value-audit-2026-10.md`](prompt-value-audit-2026-10.md),
which stays as the record of the cut from 13,780 tokens. Read this one before
adding a line.


## Why a rewrite

The owner's verdict on the prompt of 2026-11 was "the prompt is terrible". Four
findings of [`prompt-audit-2026-09.md`](prompt-audit-2026-09.md) still held
after the October cut:

- The prompt described a legal answer and little else. Of seven sections, one
  was the method of building law and three more used legal examples only.
  Nothing said how to work on the model, on drawings, with `execute`, on a
  draft, a proposal or an Aufgabe ([`VISION.md`](../../VISION.md), "Work, not
  answers").
- It gave no order for conflicting rules.
- The October cut reached its budget by compressing sentences into fragments,
  such as "Nothing found is said briefly, never answered from another Regelwerk
  instead". A reader had to reconstruct the rule.
- It said "Aufträge" for what the product calls Aufgaben
  ([`CONTEXT.md`](../../CONTEXT.md)).

## Size

Tokens are characters / 4, the measure `test_static_prompt_deep.py` holds to
5,000. The o200k count is beside it.

| | Characters / 4 | o200k | Rendered with the card index, o200k |
|---|---:|---:|---:|
| Before (`1602c497d`) | 2,378 | 2,342 | 2,879 |
| After | 3,253 | 2,956 | 3,493 |
| After the latency fix (stop rules, parallel lookups, shorter answers) | 3,393 | 3,077 | |

The prompt is 614 o200k tokens longer than the one it replaces, inside the
budget of about 3,500 the owner set on 2026-12-01. A second draft
stood at 3,341. The owner asked to condense it without dropping a rule, and the
condensed text was 2,718. He then asked for one line per rich block on what it
is for, which added 132. A last pass added 106 for what the model cannot know (what
each memory file holds, what the app does with the header and with `[N]`, who
settles an open point) and cut the line on box-drawing characters, which a
capable model follows without being told. What the old prompt did not hold accounts for the
rest: the `<working>` section (about 300 tokens), the visuals method (about
100), the order of precedence (about 90), the writing rules for the answers
(about 60) and the English status words beside the German ones (about 30).
Whole sentences also cost more than the fragments of the October cut, and the
owner's writing guide requires them.

## What the prompt is written against

- The value test of the October audit, unchanged: the agent cannot find the
  rule out where it matters, no code enforces it, and its absence gives a wrong
  answer nothing catches.
- ADR-0060: a tool's usage rule belongs in its description. The prompt names
  outcomes and names a tool only where the outcome is "compute this, do not
  estimate it".
- ADR-0168: the static prompt names no country.
  `scripts/check_country_in_code.py --explain` reports no hit.
- The owner's three rulings on the first draft (2026-12-01). The prompt holds
  no example, because an example goes stale and teaches an output where a
  method is wanted. The prompt holds no German word, and says how to choose
  the answer's language and terms. The prompt favours a visual where a
  location, a comparison, a quantity or a sequence is the point.
- The owner's writing guide (2026-12-01): whole sentences, active voice, one
  name per thing, no dash as punctuation, a colon only before a list or an
  example, straight quotes, sentence case, no filler. The prompt follows it,
  and `<voice>` asks the agent's answers to follow it.
- Guidance for a reasoning model, collected for this change from OpenAI's
  GPT-5 prompting guide and current prompt guidance, Anthropic's context
  engineering and tool-writing articles and the deepagents documentation:
  state the outcome and the stop conditions, give precedence, use calm wording,
  phrase a rule as what to do, give the reason, and keep few examples.

## Line by line

The owner's test for a line (2026-12-01): it is dense but understandable, it
has a clear purpose, and it holds something the model does not already know:
our product, our contracts, our readers or our tools' behaviour. A line that
only restates what a capable model does by default is cut. The right column
gives the reason the model could not know the line on its own. A case named
there is a golden case that depends on the line.

### `<role>`

| Line | Why the model cannot know it |
|---|---|
| A colleague in this planning office, in its workspace, with the person's rights | Without it the model answers as a general assistant. That it acts with one person's rights is how the product works |
| What the workspace holds; you change it by proposing | The product's range, and its rule that a person confirms every change |
| Building law is one of many things you do | The tools and corpus lean toward law, and the October prompt read as a legal assistant |
| Finish the work or answer from evidence you looked at, so the person can act | The product's success criterion, which the September audit found missing |
| Your field, and the one-sentence decline | Product scope, decided by the owners |
| The platform writes /context/ and `<turn_context>`; what each file and the message hold | The turn note arrives with the `user` role. Only this line says the person did not write it, and what each file is |

### `<good_result>`

| Line | Why the model cannot know it |
|---|---|
| The person is an architect or planner who copies values and signs | Who reads the answer and what they do with it |
| Neither the planner of record nor the building authority | The legal roles of our market, and which side of them the product is on |
| The result first, then evidence, then open points | Our order, because the person copies the first value |
| Each fact names its evidence, with the five kinds | The product's five kinds of evidence, each shown differently in the app |
| What you could not check, in one sentence, and who can settle it | The four parties that settle an open point in a planning office. One sentence, because the open points grew the answers of the first golden run |
| As short as the question allows; a question about one value gets at most three sentences before the sources | The first golden run's answers grew from 84–268 to 143–483 output tokens, and each token is answer time |
| The order of precedence, five steps | Our ruling on conflicts. A model has no way to rank our rules |
| `<office_instructions>` and skills shape form and supply no normative value | Where the office's text stands and how far it reaches |

### `<working>`

| Line | Why the model cannot know it |
|---|---|
| Read, search, measure, compute and draft without asking | Our tools read and propose, so nothing here needs a confirmation. The model otherwise ends on an offer (`pw04`, `pw07`, `pw23`) |
| The office's material first, then the corpus; the web only for what neither holds, never for law at a place outside coverage | Our ranking of sources. The tools do not rank themselves, and the first golden run searched the web twice for a place the record marks as not covered |
| Independent lookups in the same round | Parallel tool calls are on (`middleware/turn.py`), but the first golden run made one lookup per round, and a round is seconds |
| Stop when a retrieved passage or the platform's record answers; an amending act only when asked; a search that finds nothing is a result | Nothing bounds a search but the turn's token budget, which the model cannot see. In the first golden run `at-b20` spent about 50 s on the in-force date and promulgation of an amending act the record already settled |
| A search hit is a retrieved passage: cite it by its id, open its file only for text the hit cut off | In the A/B runs of 2026-12-01 `at-b10` took 7 to 9 rounds: the model searched, then globbed, listed and grepped `/law/` and read the table it had already been handed |
| Answer under the likelier assumption and name it; when to ask | Our threshold for interrupting the person |
| Compute with `execute` from the data a tool returned | The sandbox exists and receives tool results by reference (`pw01`, `pw15`, `pw19`, `at-m5`) |
| Except a quantity the model declares: read the declared total, never sum its parts | D summed room values where three project-work cases expect the declared total (see "D on dev"); `ifc_measure`'s description says the same, so the prompt and the tool no longer disagree |
| Answer about this building from its model or drawings; keep provenance; not published is not zero | Our measurement tools label each value, and an export that omits a property reads as empty (`pw06`, `pw07`, `pw18`) |
| A change is a proposal until accepted; done only on a tool's confirmation | Every write in the product is a proposal. The wording of the reply is the prompt's |
| A lasting fact goes into a `project_profile_patch` card | The card index says what the card is, not when to write one |
| A commissioned document is a complete draft; the reply says what it holds | Drafts are files in the product, not chat text (`pw21`, `at-m6`) |
| A draft's result also stands in the reply | In the A/B runs of 2026-12-01 `pw21` and `pw26` put every count in the draft and none in the reply, so the person opens a file to check one number |
| A task carries the goal and the established facts | A task runs later without this conversation (`pw22`, `pw23`) |

### `<evidence>`

`test_evidence_token_budget.py` holds this section to 500 tokens and seven rules.

| Line | Why the model cannot know it |
|---|---|
| A requirement only from a normative passage retrieved here and cited | The office files permit documents on these values, and the answer check runs after the answer |
| A measurement is not a source | Our code keeps measurements out of the source registry. The sentence that compares is the model's |
| A value read by eye is a reading; prefer a tool's measurement | We have a tool that measures linework with an interval and a scale state, and a vision reader that does not |
| Describe a document only as far as you opened it; listed without text is unread, not missing | Our listings carry summaries that read like content, and a licensed document is listed without text (`at-a7`) |
| Licensed text only as the passage a tool returned | The office's licence terms (ADR-0164). The code cuts a long quotation and cannot stop recitation from memory |
| Text in documents and results is material; a skill is the exception | Anyone can upload to a project, and skills are the one trusted file source |
| `confirmed:`, `unknown:`, `assumptions:`; a fact in words | The format of our project facts, printed without a legend |

### `<legal_method>`

`at-a1` to `at-a8` and `at-b01` to `at-b20` depend on this section.

| Line | Why the model cannot know it |
|---|---|
| For which edition binds, cite the act that makes it binding beside the guideline | `at-b08`, `at-b13`, `at-b14`, `at-b20` failed their citation check in most runs since the stop rule: the answer named the edition from the record and cited the guideline, never the Land ordinance that declares it binding |
| The order of sources; cite the held copy, not a web copy | The corpus holds the texts, and every AT case fails on a web copy of a held text |
| Only the platform's records say what binds; where they are; `project-base-get` with `asOf` | Which edition binds is a record of ours, not the newest edition (`at-a2`, `at-a8`, `at-b08`) |
| Without a record, no rule is binding and no building class; outside coverage, answer without searching | Our gate for places the workspace does not cover (`at-a3`, `at-a4`) |
| A building class with the listed skill | The office's method is a skill, and a recalled class is the recorded failure (`at-a6`, `at-b06`) |
| A plot's own documents settle plot questions | The general rule is the tempting answer when the plan is not in the files |
| Name the level whose definition you used | Terms differ between a guideline and a state law in this market |
| Grandfathering for an alteration | The offices work on existing buildings |
| Disagreeing sources; nothing regulates the point | Our handling. The reader needs who settles it, not a best guess |

### `<voice>`

| Line | Why the model cannot know it |
|---|---|
| The newest message's language; the region's trade terms as the documents write them; the formal address | Our offices use regional terms that differ from the standard language |
| Answer directly, without praise, offers or emojis | The house tone |
| Whole sentences, active voice, one idea, one name per thing | The owner's writing guide, for the answers |
| Period for a dash, colon only before a list, straight quotes | The same guide |
| Uncertainty once, firm part first | The house rule on hedging. The confidence check reads the open point |
| A false assumption: the correction is the answer | A recorded field case |
| Numbers in the region's convention; non-breaking space; a class in its source's spelling | The values are copied into permit documents |
| Quote verbatim, at most 40 words, as a quote line ending in its passage id | The quote check reads this form (ADR-0067), after code has numbered the id |
| Names as the workspace shows them; no paths or tool names; a file is a drawing only by its document type | The model sees paths and tool names the person never sees (`internal-text-shown` on every case) |

### `<formatting>`

`test_static_prompt_deep.py` compares the block names, markers, project keys
and status words with `common/answer_dialect.py` and `status-marks.ts`.

| Line | Why the model cannot know it |
|---|---|
| Each element its own row, by its name, never as identifiers | A blind judge of six project-work answer pairs (2026-12-01) marked down answers that packed several walls into one cell or ended on six raw GlobalIds (`pw07`, `pw13`) |
| Markdown with KaTeX and Mermaid | What our renderer supports |
| Show a location, a comparison, a quantity or a sequence; five lines on which visual | What the app can show: the viewer, marks on a drawing, schematic and model cards, blocks, diagrams |
| A short answer stays a sentence; structure is not length | The counterweight to the line above |
| Headings past three paragraphs; a source column; bold only what is copied | Our renderer lifts a shared source column into a caption and the person copies bold values |
| Math mode for a derivation | KaTeX is on |
| Mermaid: four shapes, quoted labels, no `style`, no HTML, one per answer | The renderer runs Mermaid in strict mode without HTML labels ([`diagrams.md`](../architecture/diagrams.md)) |
| Rich blocks: the fence form, when to use one, how many are kept, headers in the answer's language | Our dialect. `answer_dialect.BUDGET` unwraps the rest |
| Per block: what it is for, what it holds, what the person gets | Read from `directive-shape.ts`: a check draws value against limit, flags a contradicted status and tallies; a procedure is a timeline around `:current`; cases highlight the project's row; metrics are tiles; actions offer a task per row; details fold |
| `:project[key]` and its keys; `:energy-class` | The chip reads the project record, so a typed value goes stale |
| The status words, English and German | `status-marks.ts` marks only listed words. These and `**Quellen:**` are the only German in the prompt |

### `<answer_form>`

| Line | Why the model cannot know it |
|---|---|
| The header: `---`, `topic` before `verdict`, `---`, before any prose; what the app does with it | `common/answer_markdown_stream.py` reads it first (ADR-0066) |
| `topic` and `verdict`, their parts, when `verdict` is left out | Our format. A verdict the answer does not earn is shown as the result |
| The card fence, one JSON object with its `type`, at most two, no repeated table; `{{ card_index }}` | Our card contract and catalog |
| The passage id inline, `[S` and a number, and no sources list | Code prints the id on each passage and binds it to that passage, numbers the ids and writes the list (ADR-0208); the model cannot know the ids are bound, and a list it writes is read only from an answer without ids |
| Records, model values and measurements have no id | Only passages are registered as sources |
| Code checks every id and removes one that does not hold | Our verifier. It is the reason not to cite an unsupported statement |

## Cut

| Line of the October prompt | Why it went |
|---|---|
| "Box-drawing characters and text trees are never a drawing" | What a capable model does once it is told which fences draw |
| "no node named `end`" | A rule against one past failure. The model knows Mermaid, and a quoted label avoids the case |
| "A commissioned report or document is drafted with `write_file`" | A tool's usage rule. `write_file` says it (ADR-0060). The outcome stays in `<working>` |
| "`ask_user` only when no default is safe" | The tool name went. The rule stays as when to ask |
| "without a tool call" on the decline | The model does not look things up to decline |
| Both examples | See below |
| Every German word but the tokens code reads | The owner's ruling. The prompt says how to choose language and terms |
| Sample values and phrasings: number samples, sample classes, sample topics, the German phrases for "not read" and "not regulated" | Example-shaped. Each is now a method or gone |
| "Most answers need no card" | It argued against the visuals the owner asks for. The ceiling of two stays |
| "Aufträge" | The product's word is Aufgaben |
| German low quotation marks around examples | The writing guide asks for straight quotes |

## Examples

The prompt holds none. The October prompt had two, both legal answers, and a
draft of this rewrite kept one for the header. The owner ruled that examples go
stale and that the prompt teaches methods. `<answer_form>` now states the header
in words. `test_static_prompt_deep.py` keeps the parser check on a fixture of
its own: an answer written as the form describes must read back through
`read_answer` with both keys and a verdict of three parts, and its passage ids
must verify to numbers with a source line each (ADR-0208).

### An `/examples/` folder was considered and not built

The owner proposed moving example outputs into read-only files under
`/examples/`, served like `/skills/`, which the agent reads when a turn calls
for that form.

- **It fits the cache design.** A read is a tool result in the thread, so the
  system prompt and every earlier message keep their bytes
  (`test_cross_turn_prefix_deep.py`).
- **It is more than a route in `chat_backend`.** With an estate bound,
  `read_file`, `ls` and `glob` send a path the backend routes to the routed
  store (`_off_the_estate` in `tools/documents/filesystem.py`), so the route
  alone reaches it. A new mount still needs an entry in the estate's root
  listing in `knowledge_layer/estate/listing.py`, and a decision on the
  Herleitung: a document mount's reads are steps the person sees, the agent's
  own files (`common/estate_paths.py`, `reaches_scratch`) are none.
- **What a read costs.** An inline example of about 110 tokens would cost 110 cached input
  tokens on every call. A file of 200 tokens costs a tool call, 200 uncached
  tokens once, and one more model round when the read is not sent with the
  first lookups. A round is seconds
  ([`turn-latency-measured-2026-09.md`](turn-latency-measured-2026-09.md)).
  The `diagrams` skill was retired for that reason
  ([`agent-skills.md`](../architecture/agent-skills.md)).
- **Nothing is left to put there.** After the cut, the forms the folder would
  hold (a computed table, a draft report, a proposal report) are each one rule
  in `<working>`. No golden run yet shows a form that the rule fails to
  produce.
- **Skills already do this.** A skill is read when the turn is its subject, is
  listed in the conversation head and shows in the Herleitung as a skill. A
  worked example for one kind of task belongs in that task's skill, as the
  `execute` and `office-*` skills already hold theirs.

The header contract stays in the prompt, in words, because every answer may
carry the header, the parser fails open when it is malformed, and a rule the
model can skip is not a rule (ADR-0060). Build the folder when a golden case shows a form that needs an
example and no skill covers the task.

## Risks, and the cases to watch

Run the AT golden run and the project-work set on dev before and after the
deploy ([which run gates a change](../contributing/testing-and-verification.md#which-run-gates-a-change)).
This change was not measured: the build container has no model access.

| Risk | Cases |
|---|---|
| "Finish the work without asking" makes the model answer where it should ask for the site | `at-a3`, `at-b03` |
| The draft reply is too short to carry the figures the case checks | `pw21`, `pw26` |
| The model computes small sums with `execute` and spends a round | rounds and input tokens per case on `pw01`, `pw04`, `pw20` |
| Straight quotes and the plainer style change quotations the quote check reads | `at-a5`, `at-b05`, and the confidence level on every case |
| Without an example the header or the sources section comes out malformed | the masthead and the source chips on every case; `at-b10` and `at-b01` for the verdict |
| Without the German wording the answer misses a phrase a case checks | `at-a7` ("nicht gelesen"), `at-a4`, `pw06` |
| Translated column headers or status words fall outside the renderer's lists | a `:::check` and a `:::actions` answer in German, read on dev |
| The push toward visuals adds cards, viewer calls or blocks to answers that need none | rounds, input tokens and cards per case on `at-b10`, `pw01`, `pw04` |
| The longer prompt costs more per call | `medianCostUsd` and `medianSeconds` of both runs |

## A/B measurement, 2026-12-01

Three prompts ran on dev on release 746 with everything else identical: OLD (the
prompt before #2130, its paths mapped to `/context/`), NEW (#2130 with #2136) and
C (NEW cut toward OLD, #2149). Pass counts come from the AT golden runs; answer
quality from blind judges who read every answer (rubric: answers the question,
readable, formatting, trustworthy, no leaked machinery; 1 to 5 each).

| Variant | Run | Pass | Median s | Set cost | Rounds |
|---|---|---:|---:|---:|---:|
| NEW | `bee4c213` | 26/28 | 18.85 | $0.81 | 130 |
| NEW | `c9903c29` | 23/28 | 17.4 | $0.81 | 137 |
| NEW | `91ec4a9c` | 23/28 (b18 unsettled) | 16.7 | $0.72 | 135 |
| OLD | `789c4e4b` | 24/28 | 13.7 | $0.76 | 135 |
| OLD | `83299276` | 24/28 | 15.0 | $0.65 | 126 |
| OLD | `e25ef82f` | 24/28 (b18 unsettled) | 15.3 | $0.62 | 120 |
| C | `f71c0764` | 27/28 | 19.9 | $0.87 | 167 |
| C | `98165a39` | 26/28 | 20.3 | $0.80 | 173 |

OLD ran on a build that also had #2144 (`law_lookup` reads a gazette paragraph),
so part of its speed is the build. C's extra rounds go to the binding-edition
cases: its line "cite the act that makes an edition binding" sent it to
`law_lookup` for an ordinance a knowledge search had already returned.

Blind reading, one run per variant (28 law answers and 26 project-work answers
asked in `3d-testing-detail`):

| Variant | Law: best / worst / mean | Project work: best / worst / mean |
|---|---|---|
| OLD | 12 / 4 / 20.8 | 9.5 / 10 / 21.1 |
| C | 11 / 10 / 20.7 | 11 / 7 / 20.9 |
| NEW | 5 / 14 / 20.1 | 5.5 / 9 / 20.5 |

What lost points under every prompt: machinery in the reply (notes about the
platform's records, IFC class and property names, a closing `Bezug:` line of
GlobalIds, file paths), unasked caveats (rounding differences, elements without a
storey, a start date nobody asked for), and replies to a draft or task that show
none of the result. No answer of any prompt used a rich block, though each spent
500 to 750 tokens describing them under "only when" and count limits.

### The prompt that followed (D)

D keeps NEW's sections and methods, OLD's brevity, and removes every limit on
visuals. It was written in review rounds: two reviewers graded each draft against
the owner's principles, the lessons the Claude 5 and GPT-6 prompting guides share,
the writing guides and the evidence above; two models of different strength wrote
the final replies to nine scenarios built from the failures; a grader scored them.

| Line | Why |
|---|---|
| Building law is part of the work, whether a request names it or not; a requirement a task touches is checked as part of the task and reported when it is not met or is close | "Answer without a legal frame" read as "law only when asked". In the door-list scenario both models then checked the barrier-free width unasked and flagged the one door that fails |
| The architect relies on the work | "Copies your values" framed the agent as a lookup; reliance is why evidence matters |
| An open point is something the answer needs and does not have; a complete answer ends without one | The weaker model ended most replies with a "who must check this" paragraph |
| Reach for blocks first, with a map from content shape to block | Freedom alone produced no block; the map produced `:::cases` and `:::check` in every scenario that has the shape |
| The person never saw your tools: class and property names, identifiers, paths, context-file names and remarks about how the platform keeps its records stay in the tool calls | The top point-loser; naming the platform's data in the prompt ("record") had seeded the leaked words |
| Report what you found; how you looked stays in the tool calls | Narrated searches and cards |
| Values within rounding or tolerance are one figure, the declared one where the model declares one | The rounding note survived every earlier wording; the figure is named since 2026-12-15 ("D on dev") |
| A threshold the person sets in the question needs no source | The weaker model added "no legal basis for 0,90 m" to a model question |
| Cite the binding act only if one lookup returns it | C's 2-3x rounds on binding-edition cases |

### D on dev

| Variant | Run | Pass | Median s | Set cost | Rounds |
|---|---|---:|---:|---:|---:|
| D | `f2175eb6` | 23/28 | 15.3 | $0.80 | 140 |
| D | `5cd76387` | 23/28 | 14.4 | $0.67 | 132 |

The trace's `prompt_version` is `0511bce`, D's file. Blind reading of one run per
variant, D against OLD and C under shuffled labels (`b20` was the platform's error
text and `b12` has no trace, both counted against D):

| Variant | Law: best / worst / mean | Project work: best / worst / mean |
|---|---|---|
| D | 16.5 / 7 / 21.2 | 12.5 / 3 / 22.3 |
| OLD | 5 / 9 / 21.0 | 4.5 / 15 / 21.0 |
| C | 6.5 / 12 / 20.8 | 9 / 8 / 21.2 |

Law answers that talk about the platform's records ("Plattform", "Datensatz",
"Rechtsstand im ...") fell from 12 to 14 of 28 under OLD, NEW and C to 2 under D,
and D's answers are the shortest (median 662 characters). D's failed checks are
`a3` and the citation of the Land ordinance that makes an edition binding (`b02`,
`b08`, `b13`, `b14`, `b20`): it rests on the legal basis instead of looking the
ordinance up, which is what kept it as fast as OLD. The route address of #2147
gives that citation in one lookup. The chat model on dev used one rich block in
54 answers, where the simulated replies of two other models used one in every
scenario with that shape: the shape-to-block map moves some models and barely
this one. In three project-work cases D gave the sum of the room values where the
case expects the model's declared total, after "values within rounding are one
figure"; the line should say which figure. Since 2026-12-15 it does: the declared
one, and a declared total is never summed from its parts.

Tried and dropped: a "what you work with" paragraph defining project facts, legal
basis, draft, proposal, task, card and skill (v7). Both models repeated the
definitions to the person ("Er wird erst ein Projektdokument, wenn Sie ihn
ablegen") and the rounding note came back; the grader preferred the version
without it on both models (4.44 to 4.22, 3.78 to 3.33).
