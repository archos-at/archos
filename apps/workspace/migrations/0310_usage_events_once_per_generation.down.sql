-- Reverse 0310. ORDER: roll the frontend back first; the newer build's insert
-- names this index in its ON CONFLICT and fails without it. The generation ids
-- 0310 made distinct keep their suffix: nothing reads them.
DROP INDEX IF EXISTS "uniq_llm_usage_events_generation";
