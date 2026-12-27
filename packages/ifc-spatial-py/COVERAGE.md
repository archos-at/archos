# Coverage: `@grid/ifc-spatial` (TypeScript) → `ifc-spatial-py` (IfcOpenShell 0.8.5)

**What this spike answers.** §14 of agent-spatial-reasoning
rejects IfcOpenShell *"unchanged: two readers means two interpretations"* and
names the condition under which the rejection flips: *"Revisit if the geometry
pass proves materially harder in WASM than the OCCT-based stack — in which case
the honest move is to make IfcOpenShell the **only** reader, not a second one."*
This package is the measurement that decision needs: the whole operator surface,
re-implemented on IfcOpenShell, asserted against the TypeScript package's own
ground truth on the same file.

```
cd packages/ifc-spatial-py && PYTHONPATH=src python3 -m pytest tests/test_parity.py -s

# 30 passed · 44 rows · 0 findings
```

## 3. What it cannot do — measured, not assumed

**`clash_collision_many`, `clash_clearance_many` and `clash_intersection_many`
return an empty tuple for every input on this build.** Not an exception, not a
warning: an empty result.

## 7. The trap that produces plausible wrong numbers

`ifcopenshell.geom.create_shape` returns coordinates in the **element's own
placement frame** unless `settings.set("use-world-coords", True)`. Verified on
this file: without it the north window still measures 1.81 × 1.21 m — matching
its type name, which is exactly the cross-check one would use to feel safe — but
its sill reads 0.000 m instead of 0.900 m and the roof overhang is measured from
the wrong origin. Every number stays dimensionally sensible; only the building is
different. It is set once, in `SpatialModel.__init__`, and no operator may
override it.
