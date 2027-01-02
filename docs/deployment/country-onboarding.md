# Onboarding a country's knowledge

## Who does what

| Step | Who | Where |
|---|---|---|
| Open a change request, capture sources, import territories, propose records, validate, submit | the operator's agent | the platform door (`/api/platform/mcp`) |
| Paste the text of a page the fetcher cannot reach (`operator_supplied`) | the operator, through the agent | the door |
| Review each claim; mark `sourceChecked` for each record citing an operator-supplied capture | a domain expert, never the author, except as below | Platform → Countries, or the door |
| Check sources, approve as domain expert | the person, on their own yes, or their agent once they handed it over in Platform → Agents: then only what the platform finds again at an official source and a second model reads without a doubt | asked in their client, or Platform → Countries |
| Reject, give a second review, approve a new source, roll back | the person, on their own yes | asked in their client, or Platform → Countries |
| Publish to preview, publish to stable | the person, on their own yes, or their agent once they handed it over in Platform → Agents | the same |
| Entitle an office to the country | the person, on their own yes | asked in their client, or Platform → Countries |

## The country's quality bar

A country's golden cases are records too (`golden_case`, ADR-0165, amendment
"golden cases are records"): propose them in a change request once the law they
name is published, each citing the capture its expectation was read from. Mark
what you could not check `grounding: unconfirmed`; the reviewer confirms or
rewrites it, and until then it never decides a case. Austria's are
`configs/knowledge-packs/at-golden-cases.json` (29 cases, 25 of 70 expectations
unconfirmed, and six conversations).

`platform-knowledge-golden-run {countryId}` asks the released cases through the
answer path and scores them; with `changeRequestId` it runs the cases of a
request published to preview. It asks as you, in the platform organization,
which must be entitled to the country and have the switch for asking from another agent on, and it spends
that organization's model budget. Step it with `-golden-run-advance` until it
is finished. The verdicts are on the run (`-golden-run-get`) and in Langfuse,
under the dataset `golden-cases`, one dataset run per golden run, so two runs
compare case by case for a week: then the chats go, and their traces and scores
in Langfuse with them, while the verdicts stay on the run. A conversation is asked one turn at a time in one
conversation, each turn once the answer before it settled; it passes when every
turn does, and its result keeps each turn's verdict, trace, seconds and cost.
Publishing does not wait for a run: read it before you ask for the publish.
