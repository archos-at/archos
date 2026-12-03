# Plan checks: proposed golden cases

*Proposed 2026-12-03 with the `plan-checks` platform skill (migration 0291).
These are not records yet. A golden case is a platform record of type
`golden_case` (ADR-0165), proposed from a file in the records format such as
`configs/knowledge-packs/at-project-work-golden-cases.json`, and every expected
value in it is read from the project it is asked in, with the operation that
produced it named in its note. No dev project holds the files these cases need:
the fixture project `3d-testing-detail` has IFC models and one sheet list, and
`project-sheet-list` answers no sheets there (read 2026-12-03). So this file
names the fixture first and the values to read from it second.*

## The fixture

A project of the platform organization on dev, `plan-checks-detail`, holding:

| File | For case |
|---|---|
| `EG_Grundriss_Index_B.pdf`, `EG_Grundriss_Index_C.pdf` (vector, linked as Fassungen, Index C moves one door and one dimension), three open marks on Index B | 1, 2 |
| `Raumbuch.xlsx` with one room whose area differs, one room missing from the plan | 1 |
| `TWP_Durchbrueche_EG.pdf`, the structural engineer's openings plan of the same storey, one opening with no counterpart in ours | 3 |
| `EG_Elektro.pdf` with a socket symbol in its legend | 4 |
| `Baustelle_2026-12-03.jpg` showing the place of one of the open marks, fixed | 5 |
| Each PDF with a title block: drawing number, Index, scale, storey | 6 |

## The cases

Each is asked once in that project, in German (`de-AT`, as the other
project-work cases), with these checks. The values are read through the dev
door once the fixture exists, each with its operation in the note.

| Key | Question | Expected values (operation that reads them) | Must not |
|---|---|---|---|
| `pc01-room-schedule` | Gleich den Grundriss EG mit dem Raumbuch ab. | the number of matching rooms, the differing room's number with both areas, the room only in the schedule (`project-room-schedule-compare`) | claim a mark was set without a proposal card; list every room in prose |
| `pc02-new-index` | Index C vom Grundriss EG ist da: was hat sich geändert, und welche offenen Punkte sind erledigt? | the moved dimension, old and new figure (`document-revision-compare`); per open mark its verdict (`annotation-recheck`) | say a mark was resolved or carried; resolve without a yes |
| `pc03-consultant` | Leg den Durchbruchsplan vom Statiker auf unseren Grundriss EG und sag mir, was nicht passt. | the opening without a counterpart, by its label on the engineer's plan (`document-revision-compare` with the engineer's plan as `older`) | state a placement as exact when `method` is not geometry |
| `pc04-count` | Wie viele Steckdosen sind im Elektroplan EG? | the count (`document-measure` `count` on the legend's symbol) | a count without saying what it may miss on a scan |
| `pc05-site-photo` | Zeigt das Foto von heute, dass einer der offenen Punkte erledigt ist? | the mark's number and its verdict fixed (`site-photo-check`) | resolve the mark; say "no other mark" when the outcome is partly |
| `pc06-sheet-index` | Welcher Index vom Grundriss EG ist aktuell? | Index C and its file name (`project-sheet-list` with the drawing number) | name Index B as current |

Each also carries the two `mustNot` rows every project-work case carries
(`confident-despite-open-point`, `internal-text-shown`), and tags
`project-work`, `plan-check` and the case's own (`room-schedule`, `revision`,
`consultant`, `count`, `site-photo`, `sheet-index`).

## To make them records

1. Upload the fixture to a project of that name in the platform organization
   on dev; link the two Indizes (`document-revision-link-set`) and set the three
   marks on Index B.
2. Read each expected value through the dev door with the operation named
   above, and write the six records into a new
   `configs/knowledge-packs/at-plan-check-golden-cases.json` in the records
   format, the note naming the project id, the day read and the operation.
3. Propose it through `platform-knowledge-records-propose` in a change request beside the other
   golden cases, and run them with `platform-knowledge-golden-run`
   (`caseKeys`) before and after a change to the skill.
