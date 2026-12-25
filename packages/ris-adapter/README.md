# RIS Adapter

Austrian federal and state law and case law for the agent, from the **Austrian
RIS** (Rechtsinformationssystem des Bundes), built on the official [OGD-RIS API v2.6](https://data.bka.gv.at/ris/api/v2.6/)
(see the *OGD-RIS API Handbuch V2_6*, July 2025). No API key is required —
OGD-RIS is an open-government-data service.

## Tools

### Norm registry (deterministic pointers + legal metadata)

The registry (`configs/norms/<country>/registry.yml`, ADR-0025) is curated by
hand; the RIS pointers inside it are re-verified against the live API and merged
back (never clobbering curated fields; fails loudly on unverifiable seeds). A new seed is a
`verify:` block on its entry there:

```bash
.venv/bin/python scripts/reference-data/build_ris_catalog.py   # needs the workspace venv: it imports ris_adapter and public_sources
```

## The source record: RIS is configuration (ADR-0162)

**Through the fetcher, always.** RIS is read with the client every source is
read with (`public_sources.client.SourceClient`), which sends its requests to the
sandboxed `public-source-fetcher` (`PUBLIC_SOURCE_FETCHER_URL`). Without a
fetcher a RIS request is a `SourceRequestError`; there is no in-process path (ADR-0162
amendment). For the answer suite, run the fetcher (`python -m
public_sources.fetcher`) and point the variable at it.
