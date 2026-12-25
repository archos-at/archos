from __future__ import annotations

from agent.knowledge.doc_class_vocabulary import DEFAULT_DOC_CLASS  # noqa: F401
from agent.knowledge.doc_class_vocabulary import DOCUMENT_CLASS_LABELS  # noqa: F401
from agent.knowledge.doc_class_vocabulary import DOCUMENT_CLASS_LANES  # noqa: F401
from agent.knowledge.doc_class_vocabulary import DOCUMENT_CLASSES  # noqa: F401
from agent.knowledge.doc_class_vocabulary import LEGACY_DOC_CLASSES  # noqa: F401
from agent.knowledge.doc_class_vocabulary import QDRANT_DOC_CLASSES  # noqa: F401
from agent.knowledge.doc_class_vocabulary import canonical_doc_class  # noqa: F401
from agent.knowledge.doc_class_vocabulary import is_valid_doc_class  # noqa: F401
from agent.knowledge.doc_class_vocabulary import qdrant_doc_class  # noqa: F401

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

