# Sorting project mail by party and topic: the measurement (KAN-34, step 1)

KAN-34 wants project mail sorted by who wrote it (the party: Statik, Bauherr,
Behörde …) and by what it is about (the topic: „Träger DG – Lastannahme“).
Before anything assigns either, this harness says how well it does, measured
the only honest way: replaying a project's mails **in the order they were
sent** against a set labelled by hand. A random split flatters a mail sorter by
about 27 points, because a mail mostly belongs with mail received shortly
before it (Bekkerman et al. 2004: 65.8 % random, 38.5 % in time order, same
user).

The design rationale is the research report „Projektmails nach Thema
sortieren“ (2026-12, outside the repository); this page holds what the code
does and the numbers it gave.

## The gold set

One JSON file per project, format `mail-sorting-gold/1`, read by
`parseGoldSet` in `apps/workspace/bff/mail-sorting/gold-set.ts`, which refuses
a mail labelled with a party or topic the file does not list, a mail without a
topic, and a key or message id used twice.

| Field | Holds |
|---|---|
| `project`, `synthetic`, `labelledBy` | What project, whether the mails are invented, who labelled them |
| `officeDomains` | The office's own domains |
| `parties[]` | `key`, `name`, `role` (Bauherr, Tragwerksplanung, Prüfingenieur, TGA, Bauphysik/Brandschutz, Vermessung, Behörde mit Fachstelle, ausführende Firma, intern, or the office's own) |
| `topics[]` | `key`, `name`, `definition` (one sentence: the matter one can agree on), `tags` (plan numbers, Bauteile) |
| `mails[]` | `id`, `sentAt` (ISO with offset), optional `receivedAt`, `from`, `to`, `cc`, `subject`, `messageId`, `inReplyTo`, `references`, `attachments` (names), `text` (optional) |
| `mails[].gold` | `party`: the sender's party; `topics`: one or more topic keys |

The label is per mail (per Fassung of a Verlauf). The party of a Verlauf, its
counterpart, follows from its mails and is not labelled separately.

The shipped fixture `bff/mail-sorting/__fixtures__/lindenstrasse.gold.json` is
**synthetic**: 24 invented mails of a Umbau und Aufstockung with eight parties
and seven topics. It is built to hold the cases that break naive sorting: two
parties on the same public mail domain (Bauherr and Brandschutzplanerin on
`gmx.de`), a second person of a known office, two Verläufe on one topic under
different subjects, a Verlauf whose subject „Unterlagen KW 44“ carries a change
of topic, and mails with two topics. It is a regression test for the harness,
not a measurement of real mail.

## What the replay scores

`replay` in `bff/mail-sorting/replay.ts` plays the mails in send order (the
order `byFilingOrder` files them in). Each assigner sees one mail, answers,
then learns the gold label, as it would learn from the person who confirms or
corrects it.

| Measure | Meaning | Target (research report) |
|---|---|---|
| Party precision | Of the mails assigned without asking, the share assigned right | ≥ 98 %, else suggest instead of assigning |
| Party coverage | Share assigned without asking; the rest ask „Wer ist das?“ | as high as the precision allows |
| Topic top-1, top-3 | Of the mails whose gold topics include one the project already knew, the share with a gold topic first, or among the first three | top-3 ≥ 85 % |
| Share „neues Thema“ | Share of mails for which the assigner proposed a new topic, beside the gold share | 10–20 % |
| Duplicates | Mails for which it proposed a new topic though every gold topic existed: each would have opened a duplicate | falling over the project |
| Missed new | Mails that brought a new topic, for which it offered only existing ones | |

A suggested topic the project did not know yet never counts as a hit, and still takes its place among the three.

## The baselines

`bff/mail-sorting/baselines.ts` holds what exists today or was proposed in the
rejected first draft, so later steps have a number to beat:

- `exact-address`: a party is remembered per sender address.
- `sender-domain`: a party is remembered per sender domain, public mail domains
  included (the rejected draft).
- `mail-thread`: a mail inherits the topics of the E-Mail-Verlauf it joins, matched
  by `matchThread` as the E-Mail-Eingang matches it; no Verlauf means a new topic.
- `subject`: a mail inherits the topics of an earlier mail with the same base
  subject (the rejected draft).

## Running it

```bash
cd apps/workspace && bun run mail-sorting:replay [path/to/project.gold.json]
```

Without a path it replays the synthetic fixture. It prints the report as JSON
and exits 2 with the problems when the gold set does not hold.

## Results

### Synthetic Lindenstraße project (24 mails), 2026-12-12

| Assigner | Automatic | Right | Asked | Precision | Coverage |
|---|---|---|---|---|---|
| exact-address | 13 | 13 | 11 | 100 % | 54 % |
| sender-domain | 17 | 15 | 7 | 88 % | 71 % |

`sender-domain` errs exactly where two parties share `gmx.de`, and learns the
wrong one back each time: the reason step 2 never assigns by a public domain.

| Assigner | Known-topic mails | Top-1 | Top-3 | „Neues Thema“ (gold) | Duplicates | Missed new |
|---|---|---|---|---|---|---|
| mail-thread | 17 | 53 % (9) | 65 % (11) | 46 % (29 %) | 5 of 11 | 1 |
| subject | 17 | 53 % (9) | 65 % (11) | 46 % (29 %) | 5 of 11 | 1 |

On this project the Verlauf and the subject agree mail for mail. Every new
Verlauf on a known topic opens a duplicate, and a change of topic inside a
Verlauf goes unseen: the reason a topic is a project object and not a Verlauf
or a subject (step 3).

### Real projects

Not measured yet. Which pilot office's mails may be replayed, and who labels
them, is open (2026-12-12). A real set stays outside the repository.

### Acceptance of today's filing suggestions

Not read yet: this session had no access to Langfuse. The data exists: a
person's decision on a suggested part is a `piloti-decision` score with
metadata `subject: inbound_mail_suggestion` and value `accepted` or
`dismissed`, on the `filing-fit` trace with `surface: inbound_mail`
([langfuse.md](../observability/langfuse.md)). The acceptance rate is
`accepted / (accepted + dismissed)` over those scores, per environment. A
`verified_writer`'s suggestion is filed without a click and has no score, so
the rate covers the other sender classes only.
