# Expand before switch

A stored name or shape that changes in place ships in releases, in this order:

1. **Expand.** Readers accept the old and the new form, and writers keep the old one.
2. **Switch.** Writers write the new form, and a backfill rewrites what is stored
   (`backfills.md`).
3. **Contract.** The old form goes.

## Declare it

The expand's pull request adds `deploy/rollout/expands/<name>.json`. Line 1
carries the expiry marker, which `check_legacy_expiry` reads:

```json
{"expires": "drop after release 2026-W50",
  "what": "ADR-0182 phase 4, deploy 1: readers take both spellings"
}
```

The switch's pull request adds `deploy/rollout/switches/<name>.json`, naming the
expand:

```json
{"expires": "drop after release 2026-W50",
  "switches": "brand-free-stored-names"
}
```

The contract deletes both files along with the legacy readers.
