import re
from collections import Counter
from collections.abc import Iterable, Sequence

WORD_OR_NUMBER = re.compile(r"[^\W\d_]+|\d+|[^\w\s]|_")
ALIKE_AT_LEAST = 3
SHARE_ALIKE = 0.6


def pattern(name: str) -> str:
    words = name.split()
    shapes = [_coded(one) if any(sign.isdigit() for sign in one) else _spelled(one) for one in words]
    collapsed = [one for at, one in enumerate(shapes) if at == 0 or one != "word" or shapes[at - 1] != "word"]
    letters = [sign for one in words if not any(map(str.isdigit, one)) for sign in one if sign.isalpha()]
    loud = len(letters) > 1 and all(map(str.isupper, letters))
    return " ".join(collapsed) + (" in capitals" if loud else "")


def _coded(word: str) -> str:
    return "".join(_part(one) for one in WORD_OR_NUMBER.findall(word))


def _part(part: str) -> str:
    if part.isdigit():
        return "0" * len(part)
    return "A" if part.isupper() else "a" if part.isalpha() else part


def _spelled(word: str) -> str:
    return "word" if any(map(str.isalpha, word)) else word


def off_pattern(names: Sequence[str]) -> dict[int, list[str]]:
    shapes = [pattern(one) for one in names]
    if not shapes:
        return {}
    usual, count = Counter(shapes).most_common(1)[0]
    if count < ALIKE_AT_LEAST or count / len(names) < SHARE_ALIKE or count == len(names):
        return {}
    examples = [name for name, shape in zip(names, shapes, strict=True) if shape == usual][:3]
    return {at: examples for at, shape in enumerate(shapes) if shape != usual}


def repeated(values: Iterable[str]) -> set[str]:
    return {one for one, count in Counter(values).items() if one and count > 1}
