from __future__ import annotations

from datetime import date

import pytest

from agent.knowledge.law_lookup.procedure_day import AN_EDITION
from agent.knowledge.law_lookup.procedure_day import ANOTHER_DAY
from agent.knowledge.law_lookup.procedure_day import LATEST
from agent.knowledge.law_lookup.procedure_day import NO_DAY
from agent.knowledge.law_lookup.procedure_day import NO_PROCEDURE
from agent.knowledge.law_lookup.procedure_day import NO_YEAR
from agent.knowledge.law_lookup.procedure_day import NOT_A_DAY
from agent.knowledge.law_lookup.procedure_day import TOOK_EFFECT
from agent.knowledge.law_lookup.procedure_day import ProcedureDay
from agent.knowledge.law_lookup.procedure_day import Unread
from agent.knowledge.law_lookup.procedure_day import asks_pending
from agent.knowledge.law_lookup.procedure_day import procedure_day
from agent.knowledge.law_lookup.procedure_day import read_procedure

_NOW = date(2026, 12, 19)


@pytest.mark.parametrize(
    ("question", "day"),
    [
        (
            "Ein Bauansuchen wurde im November 2024 in Kärnten eingereicht und ist noch anhängig.",
            ProcedureDay("2024-11-01", "November 2024", "2024-11-30"),
        ),
        ("Eingereicht am 15. Jänner 2025, welche Ausgabe gilt?", ProcedureDay("2025-01-15", "15. Jänner 2025")),
        ("Antrag eingebracht am 3.3.2025", ProcedureDay("2025-03-03", "3.3.2025")),
        ("Application filed on 2026-02-10, which edition?", ProcedureDay("2026-02-10", "2026-02-10")),
        (
            "Die Oö. BauTV-Novelle gilt seit 1.10.2025; unser Bauansuchen wurde am 15.9.2025 eingereicht.",
            ProcedureDay("2025-09-15", "15.9.2025"),
        ),
        (
            "Das Bauansuchen wurde vor dem 31.12.2024 eingereicht.",
            ProcedureDay("2024-12-30", "vor dem 31.12.2024, the day before"),
        ),
        ("Unser Bauansuchen vom 15. Oktober 2024 ist anhängig.", ProcedureDay("2024-10-15", "15. Oktober 2024")),
        ("Antrag vom 3.3.2025, welche OIB-Richtlinie 2 gilt?", ProcedureDay("2025-03-03", "3.3.2025")),
        ("Eingereicht im Nov. 2024 in Kärnten.", ProcedureDay("2024-11-01", "Nov. 2024", "2024-11-30")),
        ("Eingereicht am 15. Jän. 2025.", ProcedureDay("2025-01-15", "15. Jän. 2025")),
        ("Bauansuchen eingereicht am 15.01.25.", ProcedureDay("2025-01-15", "15.01.25")),
        ("Bauansuchen eingereicht am 15.01.99.", ProcedureDay("1999-01-15", "15.01.99")),
        ("Bauansuchen eingereicht am 15. Mai 23.", ProcedureDay("2023-05-15", "15. Mai 23")),
        ("Das Bauansuchen wurde Mitte 2024 eingereicht.", ProcedureDay("2024-04-01", "Mitte 2024", "2024-09-30")),
        (
            "Gilt die Ausgabe April 2019 für unser am 1. März 2023 eingereichtes Bauansuchen?",
            ProcedureDay("2023-03-01", "1. März 2023"),
        ),
        ("Das Ansuchen ist seit 1.3.2026 anhängig.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Seit 1.3.2026 anhängiges Bauansuchen: welche Ausgabe?", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen anhängig seit 1.3.2026 in Kärnten", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Application pending since 2026-03-01, which edition?", ProcedureDay("2026-03-01", "2026-03-01")),
        ("Bauansuchen vom Mai 23, welche Fassung?", ProcedureDay("2023-05-01", "Mai 23", "2023-05-31")),
        ("Bauansuchen aus 2024, welche OIB-RL?", ProcedureDay("2024-01-01", "2024", "2024-12-31")),
        ("Bauansuchen im Herbst 2024 eingereicht", ProcedureDay("2024-09-01", "Herbst 2024", "2024-11-30")),
        ("Bauansuchen im Winter 2024 eingereicht", ProcedureDay("2024-12-01", "Winter 2024", "2025-02-28")),
        ("Bauansuchen vom 3/2026, welche Ausgabe?", ProcedureDay("2026-03-01", "3/2026", "2026-03-31")),
        ("Bauansuchen nach K-BTV 2024, eingereicht im Mai 2025", ProcedureDay("2025-05-01", "Mai 2025", "2025-05-31")),
        ("Bauansuchen eingereicht bis 31.12.2024", ProcedureDay("2024-12-31", f"bis 31.12.2024, {LATEST}")),
        ("Seit dem 1.3.2026 ist das Bauansuchen anhängig.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Seit 1.3.2026 ist ein Bauansuchen anhängig.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Ab dem 1.3.2026 ist das Bauansuchen anhängig.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Ein Bauansuchen liegt seit 1.3.2026 vor.", ProcedureDay("2026-03-01", "1.3.2026")),
        (
            "Bauansuchen eingereicht am 1. Mai 2025. Bescheid vom 1.12.2025.",
            ProcedureDay("2025-05-01", "1. Mai 2025"),
        ),
        (
            "Bauansuchen am 1. Mai 2025. Bescheid vom 1.12.2025.",
            ProcedureDay("2025-05-01", "1. Mai 2025"),
        ),
        ("Antrag auf Baubewilligung vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Antrag auf Erteilung einer Baubewilligung vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen um Baubewilligung vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Ansuchen um Baubewilligung vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        (
            "Bauansuchen zur Erlangung der Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Gilt die OIB-RL 2 für Antrag auf Baubewilligung vom 1.3.2026?",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Bauansuchen im Herbst 24 eingereicht.",
            ProcedureDay("2024-09-01", "Herbst 24", "2024-11-30"),
        ),
        (
            "Bauansuchen im Frühling 25 eingereicht.",
            ProcedureDay("2025-03-01", "Frühling 25", "2025-05-31"),
        ),
        (
            "Bauansuchen im Winter 25 eingereicht.",
            ProcedureDay("2025-12-01", "Winter 25", "2026-02-28"),
        ),
        (
            "Bauansuchen Mitte 25 eingereicht.",
            ProcedureDay("2025-04-01", "Mitte 25", "2025-09-30"),
        ),
        (
            "Bauansuchen Anfang 25 eingereicht.",
            ProcedureDay("2025-01-01", "Anfang 25", "2025-03-31"),
        ),
        (
            "Bauansuchen Ende 25 eingereicht.",
            ProcedureDay("2025-10-01", "Ende 25", "2025-12-31"),
        ),
        ("Bauansuchen vom 3/26.", ProcedureDay("2026-03-01", "3/26", "2026-03-31")),
        ("Bauansuchen im Winter 25/26 eingereicht.", ProcedureDay("2025-12-01", "Winter 25/26", "2026-02-28")),
        ("Bauansuchen im Jahr 24 eingereicht.", ProcedureDay("2024-01-01", "Jahr 24", "2024-12-31")),
        (
            "Bauansuchen Baujahr 24, eingereicht am 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Ein Bauansuchen ist seit 1.3.2026 wirksam anhängig.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Das Bauansuchen gilt seit 1.3.2026 als eingereicht.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Bauansuchen zwecks Erlangung der Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Antrag auf Erteilung der erforderlichen Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        ("Antrag auf positive Baubewilligung vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen betreffend Baubewilligung vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Baubewilligungsantrag vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Baubewilligungsansuchen vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        (
            "Ein seit 1.3.2026 anhängiges Bauansuchen ist nach der geltenden OIB-RL 2 zu beurteilen.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Ein Bauansuchen ist seit 1.3.2026 eingereicht und nach der geltenden OIB-RL 2 zu beurteilen.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Seit 1.3.2026 gilt das Bauansuchen als eingereicht und ist bei der Baubehörde anhängig.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Seit 1.3.2026 gilt das Bauansuchen als eingereicht und ist für die OIB-RL 2 maßgeblich.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        ("Bauansuchen nach Punkt 2.5.10 vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen nach Abs. 4.2.10 vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        (
            "Bauansuchen Breite von 2.5.10 m eingereicht am 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Für ein seit 1.3.2026 eingereichtes Bauansuchen gilt die OIB-RL 2.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Bei einem seit 1.3.2026 anhängigen Bauansuchen gilt die OIB-RL 2.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        ("Eingereicht wurde 15.01.25.", ProcedureDay("2025-01-15", "15.01.25")),
        ("Bauansuchen wurde 15.01.25 eingereicht.", ProcedureDay("2025-01-15", "15.01.25")),
        (
            "Antrag auf Erteilung der erforderlichen positiven Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Antrag auf Erteilung der erforderlichen baubehördlichen Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Antrag auf Erteilung einer bereits erteilten Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Bauansuchen betreffend die Erteilung der Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Die OIB-RL 2 gilt für ein seit 1.3.2026 eingereichtes Bauansuchen.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Die OIB-RL 2 gilt für ein seit 1.3.2026 anhängiges Bauansuchen.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Für ein seit 1.3.2026 beantragtes Bauansuchen gilt die OIB-RL 2.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Für ein seit 1.3.2026 gestelltes Bauansuchen gilt die OIB-RL 2.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        ("Bauansuchen nach Abschnitt 3.1.25 eingereicht am 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen Breite 2.5.10 eingereicht am 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen Aktenzahl 2.5.10 eingereicht am 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen Geschäftszahl 2.5.10 eingereicht am 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen gemäß 12.34.56 eingereicht am 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen mit 2.5 Stück eingereicht am 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen mit 2.5.10 Stück eingereicht am 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen am 10.11 bis ca 11 Uhr eingereicht am 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Wurde 15.01.25 eingereicht?", ProcedureDay("2025-01-15", "15.01.25")),
        ("Ist 15.01.25 eingereicht worden?", ProcedureDay("2025-01-15", "15.01.25")),
        ("Spätestens 15.01.25 eingereicht.", ProcedureDay("2025-01-15", f"Spätestens 15.01.25, {LATEST}")),
        (
            "Bauansuchen vor 15.01.25 eingereicht.",
            ProcedureDay("2025-01-14", "vor 15.01.25, the day before"),
        ),
        (
            "Bauansuchen nach 15.01.25 eingereicht.",
            ProcedureDay("2025-01-16", "nach 15.01.25, the day after"),
        ),
        (
            "15.01.25 wurde das Bauansuchen eingereicht.",
            ProcedureDay("2025-01-15", "15.01.25"),
        ),
        (
            "Bauansuchen Datum 15.01.25 eingereicht.",
            ProcedureDay("2025-01-15", "15.01.25"),
        ),
        (
            "Antrag auf Erteilung der rechtzeitig beantragten Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Antrag auf Erteilung der nachträglich erteilten Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Antrag auf Erteilung der ursprünglich beantragten Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Antrag auf Erteilung der zuletzt beantragten Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Antrag auf Erteilung der rechtskräftig erteilten Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Antrag auf Erteilung der ordnungsgemäß erteilten Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Bauansuchen längstens Mai 2026 eingereicht.",
            ProcedureDay("2026-05-31", f"längstens Mai 2026, {LATEST}"),
        ),
        (
            "Bauansuchen bis längstens 15.05.2026 eingereicht.",
            ProcedureDay("2026-05-15", f"bis längstens 15.05.2026, {LATEST}"),
        ),
        (
            "Bauansuchen längstens 15.05.2026 eingereicht.",
            ProcedureDay("2026-05-15", f"längstens 15.05.2026, {LATEST}"),
        ),
        (
            "Bauansuchen spätestens am 15.05.2026 eingereicht.",
            ProcedureDay("2026-05-15", f"spätestens am 15.05.2026, {LATEST}"),
        ),
        (
            "Bauansuchen spätestens zum 15.05.2026 eingereicht.",
            ProcedureDay("2026-05-15", f"spätestens zum 15.05.2026, {LATEST}"),
        ),
        (
            "Bauansuchen spätestens am Mai 2026 eingereicht.",
            ProcedureDay("2026-05-31", f"spätestens am Mai 2026, {LATEST}"),
        ),
        (
            "Bauansuchen längstens am 15.05.2026 eingereicht.",
            ProcedureDay("2026-05-15", f"längstens am 15.05.2026, {LATEST}"),
        ),
        (
            "Bauansuchen höchstens am 15.05.2026 eingereicht.",
            ProcedureDay("2026-05-15", f"höchstens am 15.05.2026, {LATEST}"),
        ),
        (
            "Bauansuchen maximal am 15.05.2026 eingereicht.",
            ProcedureDay("2026-05-15", f"maximal am 15.05.2026, {LATEST}"),
        ),
        (
            "Antrag auf rechtzeitig beantragte Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Antrag auf nachträglich erteilte Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Antrag auf ursprünglich beantragte Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Antrag auf zuletzt beantragte Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Antrag auf rechtskräftig erteilte Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Antrag auf ordnungsgemäß erteilte Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        ("Bauansuchen nach Pkt. 2.5.10 vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen nach § 1.2.34 eingereicht am 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen nach Paragraph 1.2.34 eingereicht am 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Beantragung vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Die Beantragung war am 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen nach Ziff. 2.5.10 eingereicht am 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen nach Ziff. 2.5.10 vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        (
            "Bauansuchen zum Zweck der Erlangung der Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Antrag auf Erteilung der grundsätzlich erforderlichen Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Antrag auf Erteilung der grundstücksbezogenen Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Antrag auf Erteilung der grundbuchmäßigen Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        ("Bauansuchen nach UAbs. 4.2.10 eingereicht am 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen insb. nach Ziff. 2.5.10 vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen allg. nach Ziff. 2.5.10 vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen bspw. nach Ziff. 2.5.10 vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen zzgl. nach Ziff. 2.5.10 vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen einschl. nach Ziff. 2.5.10 vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Baubewilligungsbeantragung vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Beantragung der Baubewilligung vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Beantragung einer Baubewilligung vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        (
            "Beantragung der erforderlichen Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Bauansuchen zu dem Zweck der Erlangung der Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        ("Bauansuchen nach Unterabs. 4.2.10 vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        (
            "Baubewilligungsbeantragung der Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Beantragung der Erteilung der Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Beantragung der Erteilung einer Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Bauansuchen zu dem Zweck des Erwerbs der Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Bauansuchen zu dem Zweck des Erhalts der Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        ("Bauansuchen nach LGBl. Nr. 3/2026 vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen nach BGBl. Nr. 3/2026 vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen nach ABGB. § 1 vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        (
            "Bauansuchen zu dem Zweck des Erlangens der Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Bauansuchen zu dem Zweck des Erwirkens der Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Beantragung der erstmaligen Erteilung der Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Beantragung der nachträglichen Erteilung der Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Antrag auf erstmalige Erteilung der Baubewilligung vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Bauansuchen nach BGBl. II Nr. 3/2026 vom 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        ("Bauansuchen nach LGBl. vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        (
            "Application filed on May 15, 2026 in Vienna.",
            ProcedureDay("2026-05-15", "May 15, 2026"),
        ),
        (
            "Application filed on June 3, 2024.",
            ProcedureDay("2024-06-03", "June 3, 2024"),
        ),
        (
            "Im Sept. 2024 wurde das Bauansuchen eingereicht.",
            ProcedureDay("2024-09-01", "Sept. 2024", "2024-09-30"),
        ),
        ("Bauansuchen nach VfSlg. 20.123 vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen nach idgF. § 3 vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen Aufl. Nr. 3 vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Bauansuchen Hrsg. Nr. 3 vom 1.3.2026.", ProcedureDay("2026-03-01", "1.3.2026")),
        ("Application filed on May 15 2026.", ProcedureDay("2026-05-15", "May 15 2026")),
        ("Application filed on June 3 2024.", ProcedureDay("2024-06-03", "June 3 2024")),
        ("Application filed on April 15 2026.", ProcedureDay("2026-04-15", "April 15 2026")),
        ("Application filed on Sep 15, 2026.", ProcedureDay("2026-09-15", "Sep 15, 2026")),
        ("Application filed on Jan 15, 2026.", ProcedureDay("2026-01-15", "Jan 15, 2026")),
        ("Application filed on Jun 3, 2024.", ProcedureDay("2024-06-03", "Jun 3, 2024")),
        ("Application filed on Sep 5, 2026.", ProcedureDay("2026-09-05", "Sep 5, 2026")),
        (
            "The OIB guideline applies since 1.3.2026 to applications filed on 15.9.2025.",
            ProcedureDay("2025-09-15", "15.9.2025"),
        ),
        (
            "Bauansuchen eingereicht im Febr. 2026.",
            ProcedureDay("2026-02-01", "Febr. 2026", "2026-02-28"),
        ),
        ("Bauansuchen eingereicht am 15. Febr. 2026.", ProcedureDay("2026-02-15", "15. Febr. 2026")),
        (
            "Die Einreichung erfolgte bzgl. der Bauordnung am 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Die Einreichung erfolgte betr. der Bauordnung am 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Die Einreichung erfolgte lt. der Bauordnung am 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Die Einreichung erfolgte gem. der Bauordnung am 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Die Einreichung erfolgte z.B. der Bauordnung am 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Die Einreichung erfolgte u.a. der Bauordnung am 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        (
            "Die Einreichung erfolgte etc. der Bauordnung am 1.3.2026.",
            ProcedureDay("2026-03-01", "1.3.2026"),
        ),
        ("Application filed on 15 May, 2026.", ProcedureDay("2026-05-15", "15 May, 2026")),
        ("Application filed on 15th May 2026.", ProcedureDay("2026-05-15", "15th May 2026")),
        (
            "Application filed on the 15th of May 2026.",
            ProcedureDay("2026-05-15", "15th of May 2026"),
        ),
        ("Application filed on 15/05/2026.", ProcedureDay("2026-05-15", "15/05/2026")),
        ("Application filed on 05/15/2026.", ProcedureDay("2026-05-15", "05/15/2026")),
        ("Application filed on 15-05-2026.", ProcedureDay("2026-05-15", "15-05-2026")),
        ("Bauansuchen am 15/05/2026 eingereicht.", ProcedureDay("2026-05-15", "15/05/2026")),
    ],
)
def test_the_day_a_procedure_started_is_read_from_the_question(question, day):
    assert procedure_day(question, _NOW) == day


@pytest.mark.parametrize(
    "question",
    [
        "Welche Ausgabe gilt im November 2024 in Kärnten?",
        "Ist die Ausgabe Mai 2023 für ein anhängiges Verfahren anzuwenden?",
        "Gilt für ein eingereichtes Projekt die Fassung vom 1. Mai 2023?",
        "Ein Antrag wurde am 31.2.2025 eingereicht.",
        "Gilt die OIB-Richtlinie 2 Mai 2023 für ein eingereichtes Bauansuchen?",
        "Welche Ausgabe gilt für ein anhängiges Verfahren, Ausgabe April 2019 oder Mai 2023?",
        "Die Novelle gilt seit 1.10.2025, ein Bauansuchen ist anhängig.",
        "Bauansuchen, OIB-RL 2 (April 2019)?",
        "Bauansuchen nach OIB-RL 2 vom Mai 2023?",
        "Ein Bauansuchen gemäß der Richtlinie vom April 2019?",
        "Bauansuchen, Bescheid vom 1.12.2026.",
        "Ansuchen, Kundmachung am 1.12.2026.",
        "Bauansuchen nach LGBl. Nr. 3/2026, welche Ausgabe?",
        "Bauansuchen nach LGBl 3/2026, welche Ausgabe?",
        "Bauansuchen nach der K-BTV 2024?",
        "Bauansuchen vom 1. März, welche OIB-RL?",
        "Die OIB-RL 2 gilt seit 1.3.2026 für eingereichte Bauansuchen.",
        "Die Bauordnung gilt seit 1.3.2026 für Bauansuchen.",
        "Für eingereichte Bauansuchen gilt die OIB-RL 2 seit 1.3.2026.",
        "Für anhängige Bauansuchen gilt die OIB-RL 2 seit 1.3.2026.",
        "Bei eingereichten Bauansuchen gilt die OIB-RL 2 seit 1.3.2026.",
        "Bauansuchen nach GZ 15.01.25 eingereicht.",
        "Bauansuchen nach Zahl 15.01.25 eingereicht.",
    ],
)
def test_no_procedure_day_from_an_edition_another_event_a_day_of_effect_or_an_impossible_date(question):
    assert procedure_day(question, _NOW) is None


@pytest.mark.parametrize(
    ("question", "unread"),
    [
        ("Bauansuchen, OIB-RL 2 (April 2019)?", (Unread("April 2019", AN_EDITION),)),
        ("Bauansuchen, Bescheid vom 1.12.2026.", (Unread("1.12.2026", "the day of the Bescheid"),)),
        ("Ansuchen, Kundmachung am 1.12.2026.", (Unread("1.12.2026", "the day of the Kundmachung"),)),
        ("Ein Antrag wurde am 31.2.2025 eingereicht.", (Unread("31.2.2025", NOT_A_DAY),)),
        ("Die Novelle gilt seit 1.10.2025, ein Bauansuchen ist anhängig.", (Unread("1.10.2025", TOOK_EFFECT),)),
        (
            "Bauansuchen vom 15.9.2025, Bescheid vom 1.12.2025, Verhandlung am 3.11.2025",
            (Unread("1.12.2025", "the day of the Bescheid"), Unread("3.11.2025", "the day of the Verhandlung")),
        ),
        (
            "Eingereicht am 15.9.2025 oder doch am 1.10.2025?",
            (Unread("1.10.2025", ANOTHER_DAY),),
        ),
        ("Bauansuchen vom 1. März, welche OIB-RL?", (Unread("1. März", NO_YEAR),)),
        ("Bauansuchen im Mai, welche OIB-RL?", (Unread("im Mai", NO_YEAR),)),
        ("Bauansuchen, OIB-RL 2 aus 2019, eingereicht 2.2.2024", (Unread("2019", AN_EDITION),)),
        ("Bauansuchen nach der seit 2024 geltenden Bauordnung", (Unread("2024", TOOK_EFFECT),)),
        (
            "Bauansuchen eingereicht am 1. Mai 2025. Bescheid vom 1.12.2025.",
            (Unread("1.12.2025", "the day of the Bescheid"),),
        ),
        ("Bauansuchen vom 13/2026.", (Unread("13/2026", NOT_A_DAY),)),
        ("Bauansuchen vom 0/2026.", (Unread("0/2026", NOT_A_DAY),)),
        ("Bauansuchen vom 31/2026.", (Unread("31/2026", NOT_A_DAY),)),
        ("Bauansuchen am 15.05 eingereicht.", (Unread("15.05", NO_YEAR),)),
        ("Bauansuchen am 1.3. eingereicht.", (Unread("1.3.", NO_YEAR),)),
        ("Bauansuchen im Nov. eingereicht.", (Unread("im Nov.", NO_YEAR),)),
        ("Bauansuchen vor 2025 eingereicht.", (Unread("vor 2025", NO_DAY),)),
        ("Bauansuchen nach 2025 eingereicht.", (Unread("nach 2025", NO_DAY),)),
        ("Bauansuchen vor dem Jahr 24 eingereicht.", (Unread("vor dem Jahr 24", NO_DAY),)),
        ("Bauansuchen vor dem Jahr 2024 eingereicht.", (Unread("vor dem Jahr 2024", NO_DAY),)),
        ("Bauansuchen nach OIB-RL 2.1, welche Ausgabe?", ()),
        ("Bauansuchen um 10.30 Uhr eingereicht am 1.3.2026.", ()),
        ("Bauansuchen am 10.11 Uhr eingereicht am 1.3.2026.", ()),
        ("Bauansuchen nach Punkt 3.1.2 vom 1.3.2026.", ()),
        ("Bauansuchen nach Abs. 4.2 vom 1.3.2026.", ()),
        (
            "Bauansuchen vor der Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Bauansuchen und Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Bauansuchen ohne Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Bauansuchen trotz Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Bauansuchen nach der Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        ("Bauansuchen, 15.05 eingereicht.", (Unread("15.05", NO_YEAR),)),
        ("Bauansuchen (15.05.)", (Unread("15.05.", NO_YEAR),)),
        ("Bauansuchen, 1.3. eingereicht.", (Unread("1.3.", NO_YEAR),)),
        (
            "Die OIB-RL 2 gilt seit 1.3.2026 für eingereichte Bauansuchen.",
            (Unread("1.3.2026", TOOK_EFFECT),),
        ),
        ("Bauansuchen mit einer Breite von 2.5 m eingereicht am 1.3.2026.", ()),
        ("Bauansuchen nach 2.1 vom 1.3.2026.", ()),
        ("Bauansuchen am 1.3.2026 von 10.11 bis 11.00 Uhr eingereicht.", ()),
        ("Bauansuchen am 10.11 bis 11.00 Uhr eingereicht am 1.3.2026.", ()),
        (
            "Für eingereichte Bauansuchen gilt die OIB-RL 2 seit 1.3.2026.",
            (Unread("1.3.2026", TOOK_EFFECT),),
        ),
        (
            "Antrag auf Widerruf der Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Antrag auf Nichtigerklärung der Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Antrag auf Grundlage der Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Antrag auf Basis der Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        ("Bauansuchen seit dem 1.3. eingereicht.", (Unread("1.3.", NO_YEAR),)),
        ("Bauansuchen ab dem 15.05 eingereicht.", (Unread("15.05", NO_YEAR),)),
        ("Bauansuchen von 15.05 eingereicht.", (Unread("15.05", NO_YEAR),)),
        ("Bauansuchen von 1.3. eingereicht.", (Unread("1.3.", NO_YEAR),)),
        ("Bauansuchen – 15.05 eingereicht.", (Unread("15.05", NO_YEAR),)),
        ("Bauansuchen [15.05] eingereicht.", (Unread("15.05", NO_YEAR),)),
        ("Bauansuchen „15.05“ eingereicht.", (Unread("15.05", NO_YEAR),)),
        ("Bauansuchen (Neubau) 15.05 eingereicht.", (Unread("15.05", NO_YEAR),)),
        ("Bauansuchen am 10.11 bis 11 Uhr eingereicht am 1.3.2026.", ()),
        ("Bauansuchen am 10.11 bis 11:00 eingereicht am 1.3.2026.", ()),
        ("Bauansuchen am 10.11 bis ca. 11.00 Uhr eingereicht am 1.3.2026.", ()),
        ("Bauansuchen am 10.11-11 Uhr eingereicht am 1.3.2026.", ()),
        ("Bauansuchen am 10.11—11.00 Uhr eingereicht am 1.3.2026.", ()),
        ("Bauansuchen mit einer Breite bis 2.5 Meter eingereicht am 1.3.2026.", ()),
        ("Bauansuchen mit 2.5 Grad eingereicht am 1.3.2026.", ()),
        ("Bauansuchen mit 2.5 Liter eingereicht am 1.3.2026.", ()),
        ("Bauansuchen mit 2.5 ha eingereicht am 1.3.2026.", ()),
        ("Bauansuchen mit 2.5 kW eingereicht am 1.3.2026.", ()),
        ("Bauansuchen mit 2.5 Promille eingereicht am 1.3.2026.", ()),
        (
            "Die OIB-RL 2 ist seit 1.3.2026 gültig für eingereichte Bauansuchen.",
            (Unread("1.3.2026", TOOK_EFFECT),),
        ),
        (
            "Die OIB-RL 2 ist seit 1.3.2026 anwendbar für eingereichte Bauansuchen.",
            (Unread("1.3.2026", TOOK_EFFECT),),
        ),
        (
            "Die OIB-RL 2 ist seit 1.3.2026 anzuwenden für eingereichte Bauansuchen.",
            (Unread("1.3.2026", TOOK_EFFECT),),
        ),
        (
            "Die OIB-RL 2 ist seit 1.3.2026 maßgeblich für eingereichte Bauansuchen.",
            (Unread("1.3.2026", TOOK_EFFECT),),
        ),
        ("Bauansuchen mit einer Länge bis 2.5 Zentimeter eingereicht am 1.3.2026.", ()),
        ("Bauansuchen mit 2.5 Kubikmeter eingereicht am 1.3.2026.", ()),
        ("Bauansuchen mit 2.5 Kilometer eingereicht am 1.3.2026.", ()),
        ("Bauansuchen mit 2.5 Tonnen eingereicht am 1.3.2026.", ()),
        ("Bauansuchen mit 2.5 MWh eingereicht am 1.3.2026.", ()),
        ("Bauansuchen mit 2.5 kWp eingereicht am 1.3.2026.", ()),
        ("Bauansuchen mit 2.5 Stunde eingereicht am 1.3.2026.", ()),
        ("Bauansuchen mit 2.5 Sekunde eingereicht am 1.3.2026.", ()),
        ("Bauansuchen Breite von 2.5.10 Zentimeter eingereicht am 1.3.2026.", ()),
        ("Bauansuchen am 10.11 bis etwa 11 Uhr eingereicht am 1.3.2026.", ()),
        ("Bauansuchen am 10.11 bis rund 11 Uhr eingereicht am 1.3.2026.", ()),
        (
            "Bauansuchen vom 10.11 bis 2 Wochen vor Baubeginn eingereicht.",
            (Unread("10.11", NO_YEAR),),
        ),
        (
            "Bauansuchen vom 10.11 bis 17.06 eingereicht.",
            (Unread("10.11", NO_YEAR), Unread("17.06", NO_YEAR)),
        ),
        ("Bauansuchen bis spätestens 15.05 eingereicht.", (Unread("15.05", NO_YEAR),)),
        ("Bauansuchen um den 15.05 eingereicht.", (Unread("15.05", NO_YEAR),)),
        (
            "Bauansuchen zwischen dem 1.3. und dem 15.05 eingereicht.",
            (Unread("1.3.", NO_YEAR), Unread("15.05", NO_YEAR)),
        ),
        ("Bauansuchen (Neubau 15.05) eingereicht.", (Unread("15.05", NO_YEAR),)),
        (
            "Bauansuchen betreffend den Widerruf der Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Bauansuchen betreffend die Nichtigerklärung der Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Bauansuchen auf der Grundlage der Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Bauansuchen auf der Basis der Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        ("Bauansuchen gemäß 12.34.56 eingereicht am 1.3.2026.", ()),
        ("Bauansuchen mit 2.5 Stück eingereicht am 1.3.2026.", ()),
        ("Bauansuchen mit 2.5.10 Stück eingereicht am 1.3.2026.", ()),
        ("Bauansuchen mit 2.5 Std eingereicht am 1.3.2026.", ()),
        ("Bauansuchen mit 2.5 Sek eingereicht am 1.3.2026.", ()),
        ("Bauansuchen mit 2.5 MWp eingereicht am 1.3.2026.", ()),
        ("Bauansuchen am 10.11 bis ca 11 Uhr eingereicht am 1.3.2026.", ()),
        ("Bauansuchen am 10.11 bis zirka 11 Uhr eingereicht am 1.3.2026.", ()),
        ("Bauansuchen bis längstens 15.05 eingereicht.", (Unread("15.05", NO_YEAR),)),
        ("Bauansuchen bis höchstens 15.05 eingereicht.", (Unread("15.05", NO_YEAR),)),
        ("Bauansuchen bis maximal 15.05 eingereicht.", (Unread("15.05", NO_YEAR),)),
        ("Bauansuchen (Neubau (Anbau 15.05) eingereicht.", (Unread("15.05", NO_YEAR),)),
        (
            "Die OIB-RL 2 gilt für ein Bauansuchen seit 1.3.2026 und die Baubewilligung wurde beantragt.",
            (Unread("1.3.2026", TOOK_EFFECT),),
        ),
        (
            "Die OIB-RL 2 gilt für ein Bauansuchen seit 1.3.2026 und die Unterlagen wurden zur Verfügung gestellt.",
            (Unread("1.3.2026", TOOK_EFFECT),),
        ),
        (
            "Die OIB-RL 2 gilt für ein Bauansuchen seit 1.3.2026, sofern die Baubewilligung beantragt wurde.",
            (Unread("1.3.2026", TOOK_EFFECT),),
        ),
        (
            "Bauansuchen auf Grundlage rechtskräftiger Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Bauansuchen auf Grundlage gültiger Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Bauansuchen auf Grundlage erteilter Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Bauansuchen auf der Grundlage rechtskräftiger Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Bauansuchen auf Grund rechtskräftiger Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Antrag auf Aufhebung rechtskräftiger Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Antrag auf Verlängerung gültiger Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Das Bauansuchen wurde eingereicht. 1.3.2026 beginnt die Frist.",
            (Unread("1.3.2026", NO_PROCEDURE),),
        ),
        (
            "Das Bauansuchen ist anhängig. 1.3.2026 tritt die Bauordnung in Kraft.",
            (Unread("1.3.2026", NO_PROCEDURE),),
        ),
        (
            "Antrag auf Vorlage der Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Antrag auf Einsicht in die Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Bauansuchen zu dem Zweck des Verkaufs der Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Beantragung der Vorlage der Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Antrag auf Nachweis der Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Antrag auf Bau der Baubewilligung vom 1.3.2026.",
            (Unread("1.3.2026", "the day of the Baubewilligung"),),
        ),
        (
            "Application filed on May 15 in Vienna.",
            (Unread("May 15", NO_YEAR),),
        ),
        ("Application filed on May 15.", (Unread("May 15", NO_YEAR),)),
        ("Application filed on May 15th.", (Unread("May 15", NO_YEAR),)),
        (
            "Der Antrag ist da. 1.3.2026 tritt die Bauordnung in Kraft.",
            (Unread("1.3.2026", NO_PROCEDURE),),
        ),
        (
            "Das Bauansuchen betrifft OIB-RL 2. 1.3.2026 beginnt die Frist.",
            (Unread("1.3.2026", NO_PROCEDURE),),
        ),
        ("Application filed on Sep 15.", (Unread("Sep 15", NO_YEAR),)),
        (
            "The guideline applies since 2026-03-01 to applications filed before that.",
            (Unread("2026-03-01", TOOK_EFFECT),),
        ),
        (
            "The OIB guideline applies since 1.3.2026 to applications filed on 15.9.2025.",
            (Unread("1.3.2026", TOOK_EFFECT),),
        ),
        (
            "Unser Bauansuchen ist seit 1.3.2026 anhängig und die OIB-RL 2 gilt seit 1.10.2025.",
            (Unread("1.10.2025", TOOK_EFFECT),),
        ),
    ],
)
def test_every_date_not_read_as_the_procedure_s_day_is_named_with_why(question, unread):
    reading = read_procedure(question, _NOW)
    assert reading is not None
    assert reading.unread == unread


def test_a_question_without_a_procedure_reads_no_day_and_names_no_date():
    assert read_procedure("Welche Ausgabe gilt im November 2024 in Kärnten?", _NOW) is None
    assert read_procedure("Die Baubewilligung wurde beantragt.", _NOW) is None


def test_a_construction_year_is_no_filing_date():
    reading = read_procedure("Bauansuchen Baujahr 24", _NOW)
    assert reading is not None
    assert reading.day is None
    assert reading.unread == ()


def test_a_pending_procedure_or_a_transitional_rule_asks_for_the_changes():
    assert asks_pending("Das Verfahren ist noch anhängig.")
    assert asks_pending("Gibt es eine Übergangsbestimmung?")
    assert not asks_pending("Welche Ausgabe gilt in Kärnten?")
    assert not asks_pending("Wurde eine Frage gestellt?")
    assert not asks_pending("Welche OIB-RL 2 gilt, wenn eine Sicherheit gestellt wurde?")
    assert not asks_pending("Die Baubewilligung wurde beantragt.")
    assert not asks_pending("Welche OIB-RL 2 gilt, wenn die Baubewilligung beantragt wurde?")
    assert asks_pending("Beantragung vom 1.3.2026.")
    assert asks_pending("Die Beantragung war am 1.3.2026.")
    assert asks_pending("Baubewilligungsbeantragung vom 1.3.2026.")
    assert asks_pending("Beantragung der Baubewilligung vom 1.3.2026.")
