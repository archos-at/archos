from __future__ import annotations

import logging

from agent.knowledge.doc_class_vocabulary import DEFAULT_DOC_CLASS  # noqa: F401
from agent.knowledge.doc_class_vocabulary import DOCUMENT_CLASS_LABELS  # noqa: F401
from agent.knowledge.doc_class_vocabulary import DOCUMENT_CLASS_LANES  # noqa: F401
from agent.knowledge.doc_class_vocabulary import DOCUMENT_CLASSES  # noqa: F401
from agent.knowledge.doc_class_vocabulary import LEGACY_DOC_CLASSES  # noqa: F401
from agent.knowledge.doc_class_vocabulary import QDRANT_DOC_CLASSES  # noqa: F401
from agent.knowledge.doc_class_vocabulary import canonical_doc_class  # noqa: F401
from agent.knowledge.doc_class_vocabulary import is_valid_doc_class  # noqa: F401
from agent.knowledge.doc_class_vocabulary import qdrant_doc_class  # noqa: F401

logger = logging.getLogger(__name__)

CLASSIFY_MAX_INPUT_CHARS = 4000


CORRESPONDENCE_TAG = "correspondence"

DOCUMENT_TYPE_TAGS: tuple[str, ...] = (
    "Bebauungsplan",
    "Flächenwidmungsplan",
    "Grundriss",
    "Schnitt",
    "Ansicht",
    "Detail",
    "Gutachten",
    "Bescheid",
    "Norm/Richtlinie",
    "Vertrag",
    CORRESPONDENCE_TAG,
    "Foto",
    "Sonstiges",
)

DISCIPLINE_TAGS: tuple[str, ...] = (
    "Standsicherheit",
    "Brandschutz",
    "Hygiene/Gesundheit/Umweltschutz",
    "Nutzungssicherheit/Barrierefreiheit",
    "Schallschutz",
    "Energieeinsparung/Wärmeschutz",
)

MAX_TAGS = 5
MAX_TOPIC_VOCABULARY = 60


DOCUMENT_CLASS_CRITERIA: dict[str, str] = {
    "oib_guideline": (
        "An OIB-Richtlinie itself: the binding technical guideline text (OIB-Richtlinie 1 to 6, 2.1, 2.2, "
        "2.3), with numbered Punkte and requirements."
    ),
    "oib_guide": "An OIB-Leitfaden: guidance published by the OIB on how to apply or deviate from a Richtlinie.",
    "oib_explanatory_note": (
        "Erläuternde Bemerkungen: the OIB's explanatory remarks on a Richtlinie, point by point, saying why a "
        "requirement is as it is."
    ),
    "oib_definitions": "The OIB-Richtlinien Begriffsbestimmungen: the list of defined terms used by all Richtlinien.",
    "oib_reference": (
        "An OIB reference or supporting document to a Richtlinie (a national plan, reference values, a "
        "calculation basis), not the Richtlinie itself."
    ),
    "oib_amendment": "An OIB change document: what changed in a Richtlinie between two editions.",
    "external_standard": "A technical standard not issued by the OIB: an ÖNORM, an EN or Eurocode, a DIN.",
    "law": (
        "A law or ordinance: a Bauordnung, a Bautechnikgesetz, a Verordnung of a Land or the federal state, with §§."
    ),
    "other": (
        "Anything else: a leaflet, a presentation, a letter, a checklist, a publication that is none of the above."
    ),
}

DOC_CLASS_SUGGESTION_THRESHOLD = 0.8
DOC_CLASS_DECISION_SLOT = "doc_class"
DOC_CLASS_QUESTION = (
    "What kind of document is this, in the hierarchy of Austrian building regulations? "
    "Read the text, then the file name."
)


def suggest_doc_class(text: str, file_name: str, *, organization_id: str | None = None) -> str | None:
    if not text or not text.strip():
        return None
    try:
        from agent.common.decisions import choice
        from agent.common.decisions import decide_blocking

        decision = decide_blocking(
            {"file_name": file_name, "text": text[:CLASSIFY_MAX_INPUT_CHARS]},
            {"doc_class": choice(DOC_CLASS_QUESTION, {key: DOCUMENT_CLASS_CRITERIA[key] for key in DOCUMENT_CLASSES})},
            slot=DOC_CLASS_DECISION_SLOT,
            timeout=TAG_DECISION_TIMEOUT_S,
            organization_id=organization_id,
        )
    except Exception as e:  # noqa: BLE001 — a suggestion is worth less than the ingestion
        logger.warning("Dokumentart decision failed for %s: %s", file_name, type(e).__name__)
        return None
    if decision is None:
        return None
    chosen, distribution = decision.choice("doc_class")
    if not is_valid_doc_class(chosen) or chosen == DEFAULT_DOC_CLASS:
        return None
    return chosen if distribution.get(chosen, 0.0) >= DOC_CLASS_SUGGESTION_THRESHOLD else None


FALLBACK_SUMMARY_MAX_CHARS = 200


def fallback_summary_from_text(text: str | None, max_chars: int = FALLBACK_SUMMARY_MAX_CHARS) -> str | None:
    if not text:
        return None
    single_line = " ".join(text.split())
    if not single_line:
        return None
    if len(single_line) <= max_chars:
        return single_line
    return single_line[:max_chars].rstrip() + "…"


DOCUMENT_TYPE_CRITERIA: dict[str, str] = {
    "Bebauungsplan": "A development plan (Bebauungsplan): building lines, heights, density or use for plots.",
    "Flächenwidmungsplan": "A land-use zoning plan (Flächenwidmungsplan): which land may be used for what.",
    "Grundriss": "A floor plan drawing of a storey: rooms, walls, doors, dimensions seen from above.",
    "Schnitt": "A section drawing (Schnitt): the building cut vertically, storey heights and levels.",
    "Ansicht": "An elevation drawing (Ansicht): a facade seen from outside.",
    "Detail": "A construction detail drawing: a joint, a layer build-up, a connection at large scale.",
    "Gutachten": (
        "An expert's report, concept or assessment for the project (Gutachten, Konzept such as a "
        "Brandschutzkonzept, Stellungnahme, Nachweis, Berechnung)."
    ),
    "Bescheid": "An official decision or notice by an authority (Bescheid, Baubewilligung, Auflagen).",
    "Norm/Richtlinie": "A standard, guideline, regulation or law text (OIB-Richtlinie, ÖNORM, Bauordnung).",
    "Vertrag": "A contract or agreement between parties.",
    CORRESPONDENCE_TAG: (
        "Correspondence: a letter or e-mail exchanged between parties (a Schreiben, an E-Mail, a reply, "
        "an authority's letter that is not itself a Bescheid)."
    ),
    "Foto": "A photograph of a building, a site or a situation.",
    "Sonstiges": "Anything else: minutes, a list, a schedule, a form, a presentation.",
}

DISCIPLINE_CRITERIA: dict[str, str] = {
    "Standsicherheit": "Structural stability: load-bearing structure, statics, foundations.",
    "Brandschutz": "Fire safety: fire resistance, compartments, escape routes, fire brigade access.",
    "Hygiene/Gesundheit/Umweltschutz": "Hygiene, health, environment: daylight, ventilation, moisture, sanitary.",
    "Nutzungssicherheit/Barrierefreiheit": "Safety in use and accessibility: stairs, railings, ramps, lifts.",
    "Schallschutz": "Sound insulation: airborne and impact sound, acoustics.",
    "Energieeinsparung/Wärmeschutz": "Energy saving and thermal insulation: U-values, Energieausweis.",
}

TYPE_THRESHOLD = 0.8
DISCIPLINE_THRESHOLD = 0.8
MAX_DISCIPLINE_TAGS = 3
TAG_DECISION_SLOT = "document_tags"
TAG_DECISION_TIMEOUT_S = 5.0


def tag_questions() -> dict[str, dict]:
    from agent.common.decisions import choice
    from agent.common.decisions import noul

    questions = {
        "type": choice(
            "What kind of document is this? Read the content and the file name.",
            {tag: DOCUMENT_TYPE_CRITERIA[tag] for tag in DOCUMENT_TYPE_TAGS},
        )
    }
    for index, tag in enumerate(DISCIPLINE_TAGS):
        questions[f"discipline_{index}"] = noul(
            "Is this document clearly about this building discipline?",
            true=f"The document's subject is, in substantial part: {DISCIPLINE_CRITERIA[tag]}",
            false="The discipline is not the document's subject, or is mentioned only in passing.",
        )
    return questions


def tags_from_decision(decision) -> list[str] | None:
    chosen, distribution = decision.choice("type")
    if chosen not in DOCUMENT_TYPE_TAGS or distribution.get(chosen, 0.0) < TYPE_THRESHOLD:
        return None
    tags = [chosen]
    disciplines = sorted(
        (
            (p, index)
            for index in range(len(DISCIPLINE_TAGS))
            if (p := decision.noul(f"discipline_{index}")) is not None and p >= DISCIPLINE_THRESHOLD
        ),
        reverse=True,
    )
    tags.extend(DISCIPLINE_TAGS[index] for _, index in disciplines[:MAX_DISCIPLINE_TAGS])
    return tags[:MAX_TAGS]


def decide_document_tags(text: str, file_name: str, *, organization_id: str | None = None) -> list[str] | None:
    if not text or not text.strip():
        return None
    try:
        from agent.common.decisions import decide_blocking

        decision = decide_blocking(
            {"file_name": file_name, "text": text[:CLASSIFY_MAX_INPUT_CHARS]},
            tag_questions(),
            slot=TAG_DECISION_SLOT,
            timeout=TAG_DECISION_TIMEOUT_S,
            organization_id=organization_id,
        )
    except Exception as e:  # noqa: BLE001 — a tag is worth less than the ingestion
        logger.warning("Tag decision failed for %s: %s", file_name, type(e).__name__)
        return None
    return tags_from_decision(decision) if decision is not None else None
