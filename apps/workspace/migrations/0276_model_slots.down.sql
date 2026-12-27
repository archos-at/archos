-- Reverse 0276. Small's pin goes back to the law planner; the other small jobs
-- and the clarifier fall back to the workflow config.

UPDATE "platform_model_defaults" SET "agent_group" = 'shallow_research' WHERE "agent_group" = 'agent';
UPDATE "platform_model_defaults" SET "agent_group" = 'ingest_vlm' WHERE "agent_group" = 'vision';
UPDATE "platform_model_defaults" SET "agent_group" = 'deep_research_router' WHERE "agent_group" = 'small';

UPDATE "platform_reasoning_efforts" SET "agent_group" = 'shallow_research' WHERE "agent_group" = 'agent';
UPDATE "platform_reasoning_efforts" SET "agent_group" = 'ingest_vlm' WHERE "agent_group" = 'vision';

UPDATE "org_model_config_versions"
SET "overrides" = jsonb_strip_nulls(jsonb_build_object(
  'shallow_research', "overrides" -> 'agent',
  'deep_research_router', "overrides" -> 'small',
  'ingest_vlm', "overrides" -> 'vision'
))
WHERE "overrides" IS NOT NULL AND jsonb_typeof("overrides") = 'object';
