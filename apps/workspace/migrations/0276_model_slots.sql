-- 0276: Platform → Models has three slots: agent, small, vision.
--
--   shallow_research                              -> agent
--   deep_research_router, memory_reflection,
--   follow_ups (and summary/rerank, never stored) -> small
--   ingest_vlm                                    -> vision
--   clarifier                                     -> gone (retired with deep research)
--
-- Every stored pin keeps its model. Small takes the law-planner pin, the one
-- small job that had a platform pin of its own. Small has no reasoning effort:
-- each of its jobs keeps the effort of its own LLM ref in the workflow config.

UPDATE "platform_model_defaults" SET "agent_group" = 'agent' WHERE "agent_group" = 'shallow_research';
UPDATE "platform_model_defaults" SET "agent_group" = 'vision' WHERE "agent_group" = 'ingest_vlm';
UPDATE "platform_model_defaults" SET "agent_group" = 'small' WHERE "agent_group" = 'deep_research_router';
DELETE FROM "platform_model_defaults" WHERE "agent_group" NOT IN ('agent', 'small', 'vision');

UPDATE "platform_reasoning_efforts" SET "agent_group" = 'agent' WHERE "agent_group" = 'shallow_research';
UPDATE "platform_reasoning_efforts" SET "agent_group" = 'vision' WHERE "agent_group" = 'ingest_vlm';
DELETE FROM "platform_reasoning_efforts" WHERE "agent_group" NOT IN ('agent', 'vision');

UPDATE "org_model_config_versions"
SET "overrides" = jsonb_strip_nulls(jsonb_build_object(
  'agent', "overrides" -> 'shallow_research',
  'small', COALESCE("overrides" -> 'deep_research_router', "overrides" -> 'memory_reflection', "overrides" -> 'follow_ups'),
  'vision', "overrides" -> 'ingest_vlm'
))
WHERE "overrides" IS NOT NULL AND jsonb_typeof("overrides") = 'object';
