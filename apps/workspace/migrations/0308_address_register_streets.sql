-- address_register_streets: the streets of an address register release, for searching as a person types (ADR-0172, KAN-79).
--
-- `address_register_entries` holds one row per address (2.5 million for
-- Austria); a street prefix such as `haupt` matches about 50,000 of them. A
-- suggestion list needs streets, not addresses: one row per street key,
-- postcode and municipality of a release (about 137,000 for Austria), with the
-- place keys its addresses lie in and how many addresses it has. The importer
-- writes them with the release (`bff/site-resolution/import.ts`); this
-- migration fills them for the releases already imported.
--
-- Both prefix indexes use `text_pattern_ops`, so `LIKE 'prefix%'` is an index
-- range scan whatever the database collation is (`C.UTF-8` is not `C` to the
-- planner before Postgres 17).

CREATE TABLE IF NOT EXISTS address_register_streets (
  release_id uuid NOT NULL REFERENCES address_register_releases (id) ON DELETE CASCADE,
  street_key text NOT NULL,
  postcode text NOT NULL,
  municipality_code text NOT NULL,
  street_name text NOT NULL,
  municipality_name text NOT NULL,
  locality_name text,
  place_keys text[] NOT NULL DEFAULT '{}',
  address_count integer NOT NULL,
  PRIMARY KEY (release_id, street_key, postcode, municipality_code)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS address_register_streets_prefix
  ON address_register_streets (release_id, street_key text_pattern_ops);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS address_register_entries_street_prefix
  ON address_register_entries (release_id, street_key text_pattern_ops, house_key text_pattern_ops);
--> statement-breakpoint
COMMENT ON TABLE address_register_streets IS
  'One street (key, postcode, municipality) of an address register release, for prefix search (ADR-0172).';
--> statement-breakpoint
INSERT INTO address_register_streets
  (release_id, street_key, postcode, municipality_code, street_name, municipality_name, locality_name, place_keys, address_count)
SELECT e.release_id, e.street_key, e.postcode, e.municipality_code,
  min(e.street_name), min(e.municipality_name), min(e.locality_name),
  coalesce(array_agg(DISTINCT p.key) FILTER (WHERE p.key IS NOT NULL), '{}'),
  count(DISTINCT e.address_id)
FROM address_register_entries e
LEFT JOIN LATERAL unnest(e.place_keys) AS p(key) ON true
GROUP BY e.release_id, e.street_key, e.postcode, e.municipality_code
ON CONFLICT DO NOTHING;
--> statement-breakpoint
SELECT secure_platform_table('address_register_streets');
