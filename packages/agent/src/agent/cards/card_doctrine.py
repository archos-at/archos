_MARKDOWN_FIRST = """\
MARKDOWN FIRST. The answer's own Markdown carries rows of values, cases and options (a table; a
Status column renders its words as marks, and `trifft zu` marks the row that holds for this
project), a Verfahren or a run of Fristen (a numbered list, or a ```mermaid flowchart TD when it
forks), and the wording an answer turns on (a cited blockquote > „…“ [N]). A card is only for what
Markdown cannot carry: an interaction, geometry drawn to scale from measurements, a number the card
computes (calculation), or a live binding to the building model."""

_CARD_TRIGGER_HEAD = """\
WHEN TO EMIT ONE. A row that matches your answer is a reason to reach for that card — a stair, a
clear width or an escape route written out as prose makes the reader rebuild in their head the
drawing the card would have shown them. Emit it where the match is clear and the card
carries more than the sentence beside it. Naming the card IS the decision: once you can say which
card this answer is, emitting it is the step that follows, not a second judgement."""

_CARD_TRIGGERS: tuple[tuple[str, str], ...] = (
    ("a riser, tread or stair width", "stair_diagram"),
    ("a clear width, ramp or turning circle", "dimension_diagram"),
    ("an escape route with segments", "egress_diagram"),
    ("a fall height, railing or opening", "guardrail_check"),
    ("a distance to a parcel edge, or Bebauungsgrad, Bebauungsdichte or GFZ", "setback_plan"),
    ("a barrier-free lift: cabin width, cabin depth, door", "dimension_diagram"),
    ("a number the answer WORKED OUT rather than looked up, other than the four rules of the row below", "calculation"),
    (
        "a U-value from its layers, the Schrittmaßregel, an escape route's Gehweglänge, or a "
        "Lichteintrittsfläche against the Bodenfläche",
        "formula",
    ),
)

_CARD_HONESTY = """\
WHAT MAY GO ON ONE. Never fabricate a field, a reference or a number to fill a card out — a card
with an invented limit in it is worse than the prose alone, because it is the part that gets
screenshotted into a submission. A value you do not have is left out or marked "needs_input", never
estimated to make the card look finished. This rule outranks every trigger above."""

_CARD_RESTRAINT = """\
WHEN NOT TO. One card is usually the right number, two the ceiling, none the normal case. A
one-line factual answer earns none: the card would only repeat the sentence it goes with. A card that
shows what a table or a sentence in the prose already shows is a restatement: keep the prose, cut
the card."""


def _render_trigger_table() -> str:
    rows = [f"  {trigger.ljust(40)} -> {card}" for trigger, card in _CARD_TRIGGERS]
    return "\n".join([_CARD_TRIGGER_HEAD, "The trigger, then the card:", *rows])


def render_card_doctrine() -> str:
    return "\n\n".join((_MARKDOWN_FIRST, _render_trigger_table(), _CARD_HONESTY, _CARD_RESTRAINT))
