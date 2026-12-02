-- 0289: the storey of a mapped page is a language-neutral code, not a German
-- abbreviation (page map, 0288, ADR-0064 use 16). The ingest stored the short
-- form a title block prints ('EG', '1. OG'), and the sheet index and agents
-- over MCP read that value, so it was German in every language. The codes are
-- `basement`, `lower_ground`, `lower_<n>`, `ground`, `upper`, `upper_<n>`,
-- `mezzanine` and `attic`; the UI names them through its dictionaries. A value
-- of any other shape was never written by the ingest and becomes NULL, a storey
-- not read: the rows are derived and the next reading rebuilds them.
UPDATE "document_page_map" SET "storey" = CASE
  WHEN "storey" = 'KG' THEN 'basement'
  WHEN "storey" = 'UG' THEN 'lower_ground'
  WHEN "storey" = 'EG' THEN 'ground'
  WHEN "storey" = 'OG' THEN 'upper'
  WHEN "storey" = 'ZG' THEN 'mezzanine'
  WHEN "storey" = 'DG' THEN 'attic'
  WHEN "storey" ~ '^0+\. (OG|UG)$' THEN 'ground'
  WHEN "storey" ~ '^[0-9]+\. OG$' THEN 'upper_' || ltrim(split_part("storey", '.', 1), '0')
  WHEN "storey" ~ '^[0-9]+\. UG$' THEN 'lower_' || ltrim(split_part("storey", '.', 1), '0')
  WHEN "storey" ~ '^(basement|lower_ground|lower_[1-9][0-9]*|ground|upper|upper_[1-9][0-9]*|mezzanine|attic)$' THEN "storey"
END
WHERE "storey" IS NOT NULL;
--> statement-breakpoint
ALTER TABLE "document_page_map" ADD CONSTRAINT "document_page_map_storey_known" CHECK (
  "storey" IS NULL
  OR "storey" ~ '^(basement|lower_ground|lower_[1-9][0-9]*|ground|upper|upper_[1-9][0-9]*|mezzanine|attic)$'
);
