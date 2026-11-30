# Product decisions

Every product decision that waits on the product owner, in one place. A design
doc, review or release plan that needs one asks it in a section of its own
("Open for the product owner"); this page is where those sections are found,
and where the answers are recorded. On 2026-11-30 there were 33 such questions
in eight documents, the oldest from 2026-10-20, and nobody was reading them as
one list.

An ADR records a decision about how the system is built. This page records what
the product does for an office: who may do what, what an office is told, what
ships when. A product decision that changes the architecture still gets its ADR.

## How it works

1. **Asking.** Write the question where its reasoning is, under a heading that
   says it is open for the owner, with a recommendation. An unowned question
   without a recommendation is how specs die. Add the section's row to
   [Open](#open) in the same commit; `scripts/check_product_decisions.py`
   fails without it.
2. **Deciding.** The owner answers in the source section, with the date, and
   moves the row from [Open](#open) to [Decided](#decided). An answer that
   changes the architecture names its ADR.
3. **Revisiting.** Each decided row names what would reopen it. Usage
   overrules opinion, including the owner's ([`VISION.md`](../../../VISION.md#staying-necessary)).

The work that follows a decision is an issue in the
[ARCHOS Roadmap](https://github.com/orgs/archos-at/projects/1) project, not a
line here. Its `Kind` field says whether the issue is a staple, a bet, a fix or
a decision; a bet carries the `Review date` on which it is kept or dropped, and
`Cycle` is the two-week cycle it is planned for.

## Open

| Asked in | Since | Questions | About |
|---|---|---|---|
| [`VISION.md` § Staying necessary](../../../VISION.md#staying-necessary) | 2026-11-15 | 1 | Correct the first draft of how we die: the three threats |
| [`project-lifecycle-2026-10.md`](../../audit/project-lifecycle-2026-10.md#open-for-the-product-owner) | 2026-10-20 | 4 | The outcome model of a closed project, Ausmisten's defaults, work after handover, who may close |
| [`country-onboarding-ux.md`](../../design/international/country-onboarding-ux.md#c10-open-questions-for-the-owner) | 2026-11-12 | 8 | Releasing a country's law on prod: pointer-only statements, who releases, the expert role, municipalities, scope beyond the model code |
| [`prod-release-2026-11.md`](../../deployment/prod-release-2026-11.md#open-owner-decisions) | 2026-11-14 | 6 | What offices are told, personal memory before erasure, which flags go on, a fixed promotion cadence |
| [`rollover-to-prod.md`](../../design/international/rollover-to-prod.md#open-questions-for-the-owner) | 2026-11-14 | 4 | Legacy corpus copies, how long stable holds, no staged rollout on prod, the two prod reviewers (question 1 decided in ADR-0181) |
| [`office-experience.md`](../../roadmap/office-experience.md#open-for-the-product-owner) | 2026-11-17 | 4 | Opt-out per project, archive import as a service, who confirms the debrief, the minimum sample for numbers about authorities |
| [`cross-project-escalation.md`](../../design/cross-project-escalation.md#open-for-the-product-owner) | 2026-11-17 | 3 | Restricted folders in shared chats, memory written while closed, a visible reference-search step |
| [`agent-tool-surface.md`](../../architecture/agent-tool-surface.md#6-open-decisions-for-the-product-owner) | 2026-11-27 | 3 | Retire `surface_documents`, may the agent propose archiving, EU in-region routing |

## Decided

| Decided | By | Question | Answer, and where it is recorded | Reopen when |
|---|---|---|---|---|
| 2026-11-14 | owner | The degraded window during the law rollover | No window; the promotion carries the law ([ADR-0181](../../adr/0181-a-reviewed-dev-release-may-be-carried-to-production-once-by-the-promotion.md)) | — |
