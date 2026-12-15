from __future__ import annotations

from agent.common.norm_registry import FEDERAL_STATE_TOKENS

_FACT_LABELS: dict[str, dict[str, str]] = {
    "federal_state": {token: label for token, label in FEDERAL_STATE_TOKENS.items() if label},
    "building_class": {f"gk{grade}": f"GK {grade}" for grade in range(1, 6)},
    "construction_method": {
        "masonry_solid": "Mauerwerk/Massivbau",
        "reinforced_concrete": "Stahlbeton",
        "timber": "Holzbau",
        "steel": "Stahlbau",
    },
    "uses": {
        "residential": "Wohnen",
        "office": "Büro/Verwaltung",
        "retail": "Handel",
        "catering": "Gastronomie",
        "lodging": "Beherbergung",
        "assembly": "Versammlung",
        "education": "Bildung/Betreuung",
        "healthcare": "Gesundheit/Pflege",
        "production": "Produktion/Gewerbe/Lager",
        "garage": "Garage",
        "agriculture": "Landwirtschaft",
        "technical": "Technik/Sonstiges",
    },
    "work_type": {
        "new_build": "Neubau",
        "extension": "Zubau",
        "conversion": "Umbau",
        "refurbishment": "Sanierung",
        "change_of_use": "Nutzungsänderung",
        "demolition": "Abbruch",
        "external_works": "Außenanlagen",
    },
}
_FACT_LABEL: dict[str, str] = {token: label for labels in _FACT_LABELS.values() for token, label in labels.items()}


def facts_line(facts: dict[str, list[str | int]]) -> str:
    labels = [
        _FACT_LABEL.get(token, token)
        for fact, values in facts.items()
        for token in (f"gk{value}" if fact == "building_class" else str(value) for value in values)
    ]
    return (
        f"[Only projects with these key facts: {', '.join(labels)}. Projects whose key facts do not record this "
        "are missing; say so before you conclude anything from their absence.]"
    )
