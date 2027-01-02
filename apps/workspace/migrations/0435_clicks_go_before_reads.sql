-- 0435: a question to the CAD program that a person's click waits for. The program answers one at a time, and such a
-- question goes before those an agent asked earlier.
ALTER TABLE "cad_calls" ADD COLUMN IF NOT EXISTS "person_waits" boolean NOT NULL DEFAULT false;
