from __future__ import annotations

from dataclasses import dataclass
from dataclasses import field

from agent.common.quoted_lines import QUOTE_MARK

MIN_REPEATED_CHARS = 80
REPEATED_LINES_NOTE = "(as in [{at}], {lines})"
ALL_REPEATED_NOTE = "(nothing new, word for word: {runs})"


@dataclass(frozen=True)
class _Quoted:
    number: int
    origin: object
    index: int


@dataclass
class _Run:
    lines: list[str]
    first: _Quoted
    last: _Quoted

    def follows(self, quoted: _Quoted) -> bool:
        return quoted.number == self.last.number and quoted.index == self.last.index + 1

    @property
    def place(self) -> str:
        start, end = self.first.index, self.last.index
        return f"line {start}" if start == end else f"lines {start} to {end}"


def _quoted(line: str) -> bool:
    return line.startswith(f"{QUOTE_MARK} ")


@dataclass
class QuotedOnce:
    seen: dict[str, _Quoted] = field(default_factory=dict)

    def text(self, text: str, number: int, origin: object) -> str:
        pieces = self._pieces(text.split("\n"), origin)
        literal = [piece for piece in pieces if isinstance(piece, str)]
        runs = [piece for piece in pieces if isinstance(piece, _Run)]
        if runs and not any(_quoted(line) for line in literal):
            joined = ", then ".join(f"[{run.first.number}] {run.place}" for run in runs)
            return "\n".join([*literal, ALL_REPEATED_NOTE.format(runs=joined)])
        printed = [
            REPEATED_LINES_NOTE.format(at=piece.first.number, lines=piece.place) if isinstance(piece, _Run) else piece
            for piece in pieces
        ]
        index = 0
        for line in printed:
            if _quoted(line):
                index += 1
                self.seen.setdefault(line, _Quoted(number, origin, index))
        return "\n".join(printed)

    def _pieces(self, lines: list[str], origin: object) -> list[str | _Run]:
        pieces: list[str | _Run] = []
        for line in lines:
            before = self.seen.get(line) if _quoted(line) else None
            if before is None or before.origin == origin:
                pieces.append(line)
                continue
            run = pieces[-1] if pieces and isinstance(pieces[-1], _Run) else None
            if run is not None and run.follows(before):
                run.lines.append(line)
                run.last = before
            else:
                pieces.append(_Run([line], before, before))
        return [item for piece in pieces for item in _kept(piece)]


def _kept(piece: str | _Run) -> list[str | _Run]:
    if isinstance(piece, _Run) and sum(len(line) for line in piece.lines) < MIN_REPEATED_CHARS:
        return list(piece.lines)
    return [piece]
