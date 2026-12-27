-- A usage event is booked once per generation id of its organization. The file
-- service and the agent backend post their usage at least once; the usage route
-- looked a generation up and inserted after, so two identical batches at the
-- same moment were both booked. The insert's conflict on this index decides now.
--
-- A row from before may hold a generation another row of its organization
-- already holds. It stays, with its cost: every booking but the first gets its
-- own row id appended to the generation id, so the first keeps answering a
-- repeat of that generation. Nothing reads generation_id but the dedupe.
UPDATE "llm_usage_events" AS later
   SET "generation_id" = later."generation_id" || '#' || later."id"
  FROM (
    SELECT "id",
           row_number() OVER (PARTITION BY "organization_id", "generation_id" ORDER BY "created_at", "id") AS booking
      FROM "llm_usage_events"
     WHERE "generation_id" IS NOT NULL
  ) AS ranked
 WHERE ranked."id" = later."id"
   AND ranked.booking > 1;
--> statement-breakpoint
-- Not CONCURRENTLY: the runner wraps each migration in a transaction (see 0253).
CREATE UNIQUE INDEX IF NOT EXISTS "uniq_llm_usage_events_generation"
  ON "llm_usage_events" ("organization_id", "generation_id")
  WHERE "generation_id" IS NOT NULL;
