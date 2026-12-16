# Headless first

What you do when you add or change something a person can do in the workspace. The
reason and the design are in
[ADR-0122](../adr/0122-everything-a-person-can-do-an-agent-can-do.md) and
[`../architecture/agent-surface.md`](../architecture/agent-surface.md).

**The rule.** A capability is a route and an operation. The operation is the
capability; the UI is one client of it, and an agent is another. The agent door
offers what only the agent has: the office's workspace (its data and the actions
on it), the agent's domain knowledge (the legal corpus, BIM/IFC analysis of the
office's models) and the agent itself (`agent-ask-*`), with the person saying yes
or no to every write.

**What the door does not offer** (ADR-0122, "Amendment: the door offers what
only the agent has"). Such an operation is still written, then withheld in
[`exposure.config.ts`](../../apps/workspace/bff/agent-api/exposure.config.ts)
(`withheld: { category, reason }`), and reads as an unknown name on every door:

| Category | What | Examples |
|---|---|---|
| `external-service` | A service we only proxy or switch; the calling agent has its own | web search and its switch, the geocoder, RIS texts, WorkOS widget tokens and portal links |
| `product-config` | How the agent itself works for the office | models and their versions, zero data retention, LLM keys and provider mode, budgets and usage, settings, standing instructions, upload screening, retention policies, curated skills on or off |
| `model-compute` | Model work the caller can do itself, whose result is no office artifact | conversation titles, citation formatting, skill review |
| `ui-state` | This person's own screen or device | push devices and preferences, the preference bag, read and unread marks |
| `evidence` | Bytes kept as proof, which no model reads | a held or filed mail's original `.eml` (ADR-0137) |

A domain feature that makes an office artifact with the agent's knowledge stays on
the door (`project-summary-generate`, `project-consistency-check`,
`project-experience-extract`). The operator console (`platform`) is never on the
office door; it waits for a server of its own for platform staff.

## Nothing for the agent alone

The rule runs both ways. A capability the agent has and a person does not helps
nobody in the office: the person cannot check it, repeat it or build on it, and
what the agent found cannot be found again. So the agent uses the same thing a
person uses, never a parallel one:

- **One operation.** The person's screen, the agent in the product and an outside
  agent call the same catalog operation. A native Python tool is a cheaper binding
  of that operation for the chat agent (`shortcut: 'native:<tool>'`), never a second
  capability with its own logic beside the route.
- **One result, in one place.** What the agent makes lands where a person works:
  a comparison opens as the comparison a person sees, a finding is an Anmerkung on
  the sheet, a measurement is the tape's reading. A result that exists only in the
  agent's answer text is a capability the person does not have.
- **Seen, not hidden.** A capability a person cannot find is one the office does
  not have. Its surface names it where the work happens, not only behind a key.

`agent-native-parity.spec.ts` holds the first point: every tool the chat agent
binds names its operation, or stands in `AGENT_ONLY` with why no person needs it
(the agent's own drafts and cards, a proxied service). What is `owed` there, a
capability a person still lacks, may shrink and never grow.

The phrase is PostHog's ("let agents do everything users can", and one shared
infrastructure with one UX: lessons 13 and 17 of „38 things we've learned about
building AI products“, October 2026), turned round: let users do everything
agents can.

## The order

PostHog's phrase is "headless first, then wire up the UI". Ours:

1. Build the route, service and schema. The route is the capability.
2. Write its operation in `apps/workspace/bff/agent-api/catalog/`.
3. Wire the UI to the route.

Steps 1 and 2 land in the same change. If you build the button first, the
operation is the part that gets forgotten, and that is the part a reviewer cannot
see.

## What you must do

| When you | You must |
|---|---|
| Add an `app/api` route method a person calls | Add an operation for it in the same change |
| Add a route that is not something a person does (transport, sign-in plumbing, typing) | Add it to `NOT_AN_AGENT_CAPABILITY` in `agent-reachability.spec.ts`, with a category and a reason. A service's route on `internalApiRoute` or `publicApiRoute` needs neither |
| Add an operation | Give it its entry in `apps/workspace/bff/agent-api/exposure.config.ts`: who sees it (`external`, `agent`, `platform`), with a `reason` unless it is `OFFERED`. Regenerate `tests/fixtures/exposure.json` ([how](../architecture/agent-surface.md#the-exposure-config)) |
| Draw a card in an outside agent's own chat (an MCP App), or give one a button | An `APP_VIEWS` entry naming the operation whose result it draws, and per button an `APP_TOOLS` entry naming the operation it runs, with its `exposure.config.ts` line `app: true`; never a route of its own ([how](../architecture/agent-surface.md#mcp-apps-cards-in-the-persons-own-assistant), ADR-0142) |
| Add a route that is product configuration, a proxied service, model compute or screen state | Write its operation; its exposure entry is `withheld: { category, reason }` |
| Add or change something on the review canvas or in the chat | Its entry in `apps/workspace/bff/surface-parity/parity.config.ts`, with its mirror or a reason ([how](../architecture/agent-surface.md#surface-parity-canvas-and-chat)) |
| Offer a withheld operation again | Replace its exposure entry, and say why in the PR |
| Give the agent a native tool that does what an operation does | Set the operation's entry to `shortcut: 'native:<tool>'`, and run the answer suite's workspace set before and after |
| Change a route's body, query or meaning | Update the operation's schema and description. The schema is shared, so the type checker tells you; the description only review does |
| Move a route-local zod schema | Into `lib/<area>/<x>-wire.ts`, imported by the route and the catalog |
| Add a Python tool for a workspace capability | Do not. A capability is a route and an operation. A Python tool is for task-shaped reasoning (retrieval, IFC, canvas) |
| Touch sharing grants, folder access, custom roles, a held file let through or a legal hold lifted | Catalogue it with its `sensitivity`, and its line in `SENSITIVE` ([ADR-0122](../adr/0122-everything-a-person-can-do-an-agent-can-do.md), "Sensitive operations") |

## Checklist

- [ ] The route method has an operation, or an exemption with a category and a reason.
- [ ] The operation has its entry in `exposure.config.ts`: office work, domain knowledge or the agent itself is offered; anything else is `withheld`.
- [ ] `name` is `<entity>-<verb>`, at most 52 characters; the route method is exactly one variant of one operation, and a new capability is a variant of an existing operation where one fits (ADR-0223, `agent-catalog-ceiling.spec.ts`).
- [ ] The description says when to call it, what comes back, where ids come from, what to call next. It names only operations the same audience is offered (`description-references.spec.ts`).
- [ ] A GET route writes nothing, not even on first read; creation is its own idempotent write.
- [ ] `body` and `query` are the route's own schemas, not copies.
- [ ] `destructive`, `readOnly` and `idempotent` are right where the defaults are not.
- [ ] `cd apps/workspace && bun run test:specs --parallel bff/agent-api/` is green.
- [ ] Nothing outside `lib/agent-api/dispatch.ts` calls `runAsActingSession`.

## What fails you

`apps/workspace/bff/agent-api/agent-reachability.spec.ts`. It fails a
person-facing route with no operation and no exemption, and a malformed
operation. It also fails
when an offered operation sits on a product-configuration path
(`/api/organization/settings`, `/model-config`, `/llm-credentials`,
`/web-search`, `/upload-screening`, `/api/platform/…` and the rest of
`CONFIG_PATH_PREFIXES`) without a `reason` in its exposure entry, and when an
offered operation's text names a withheld one. It fails a route whose
operation is neither offered to some agent (as itself or as the `op#value` that
runs it) nor the person's alone with a reason (`withheld`, or `office: false`),
and a path the UI reaches through the `/api/v1` proxy without its reason in
`PROXIED_BACKEND_PATHS`.

`exposure.config.ts` does not compile without an entry for every operation, and
`exposure.config.spec.ts` fails an entry with no reason where one is due, a
`platform` entry off the `platform` domain, an entry that offers a turn a
sensitive operation, an ask or a proposal decision, and a stale
`tests/fixtures/exposure.json`. `packages/agent/tests/tools/test_exposure_config.py`
fails a `native:<tool>` the agent does not have.

## Not sure it deserves a tool

Three layers (ADR-0122): every route method one variant of one operation (ADR-0223); a hand-written
task-shaped tool where an agent needs more than CRUD; a skill that teaches
composition. If a person can click it, it is layer one, whether or not you think
an agent would ask for it. Whether the door offers it is the separate question
above: write the operation either way, and withhold it when it is not office work.
