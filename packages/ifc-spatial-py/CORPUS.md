# The corpus run: eleven exports, one library, eleven defects

This document is the run that stops hiding it. Eleven third-party exports —
ArchiCAD 18 and 20, Revit 2011 / 15.3 / 24, Allplan 2017, SketchUp 2024, SDS/2,
IFC2X3 and IFC4, metres and millimetres and **feet** and **inches**, 0.2 MB to
151 MB, one model 907 km from the origin and one with no `IfcSpace` at all —
plus seven files deliberately broken. Every operator was run on every file, every
declared `Qto_*` floor area was compared against the geometry, and every phase was
timed and its peak RSS recorded.

```
cd packages/ifc-spatial-py && PYTHONPATH=src python3 -m pytest tests -q

# 135 passed
```

**The corpus is not in this repository and must never be.** These are other
people's models — 250 MB of them, under their own licences. They were fetched
into `/tmp/ifc-corpus/`, and every defect they exposed is reproduced in
`tests/test_corpus.py` from the in-repo sample house or from a synthetic IFC the
test writes itself.

## 5. Far from the origin

The one thing a *consumer* must not do is round. `extent()` on a Trapelo door
reports `box.min = [219896.2893191515, 907167.8389869643, 59.1312]`; a caller
that prints that to two decimals has thrown away the tenth of a millimetre the
answer's stated tolerance depends on. That is a rendering rule, not a defect, and
it is worth writing down because it only becomes visible on a file like this one.

## 8. What this run did **not** test

- **The segfault guard is a guard.** The byte check catches truncation, which is the
  realistic corruption, and the trial parse in a child caught every crash we could
  provoke while a file opens; that is a test run, not a proof. A crash later, in the
  geometry pass, still takes the process. The worker process remains the answer.
