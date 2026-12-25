-- 0377: an answer whose elements the person's view did not show waits for their
-- own press. The agent's highlight paints only what the window and story the
-- person has open show, so such an answer painted nothing: `painted_nothing`
-- tells it from one whose highlight was ended, whose answer folds.
ALTER TABLE "cad_showings" ADD COLUMN IF NOT EXISTS "painted_nothing" boolean NOT NULL DEFAULT false;
