# Public sources

Legal and geodata sources as **configured records**, not code (ADR-0162). A
record names a protocol (an *access type*, which fetches bytes) and a format
(an *engine*, which turns the bytes into anchored passages), and carries
everything that belongs to that one source: its URLs, vocabularies, hosts,
terms, what data may flow to it, and how a change is noticed.

## Adding a source

1. Find the publisher's own interface. Prefer, in this order: an ELI or Akoma
   Ntoso service, a documented REST API, published pages. Read its terms; the
   licence class goes into `terms.licence`.
2. Write `configs/sources/<territory>/<name>/source.yml`. Copy the record whose
   protocol matches (`at/ris` for `rest`, `ch/fedlex` for `http_eli`).
3. Record one exchange per operation you use: fetch each URL the access type
   will request once, by hand, save it under `fixtures/`, and name it in
   `fixtures[].responses`. Say in `expect` what the engine must find (title,
   anchors in order, text it contains, text it must have dropped).
4. Run it:

   ```bash
   .venv/bin/python -m public_sources test <id>
   .venv/bin/pytest packages/public-sources/tests -q
   ```

   A request the record builds that the fixture did not record fails the run,
   so the fixture proves the request as much as the parse.

## Rules

- **Nothing tenant-specific leaves.** The guard forwards only the headers in
  `egress.FORWARDED_HEADERS`; a `site_keyed` source needs a privacy review and a
  register row before it is published (design 6.4).

## The norm registry's pointers

The RIS pointers in `configs/norms/<country>/registry.yml` are re-verified
against the live API; a new seed is a `verify:` block on its entry there.

```bash
.venv/bin/python scripts/reference-data/build_ris_catalog.py   # needs the workspace venv
```
