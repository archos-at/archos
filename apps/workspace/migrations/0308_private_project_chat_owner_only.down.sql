-- Undo 0308: back to 0269. No ORDER: the frontend reads the same either way.
--
-- Not lossy: no row is written or deleted. A private chat in a project is the
-- organization's again at the database; a chat without a project stays its
-- owner's.
CREATE OR REPLACE FUNCTION personal_conversation_hidden(conversation text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT current_system_reader() IS NULL AND EXISTS (
    SELECT 1 FROM conversations c
    WHERE c.id = conversation AND c.organization_id = current_org() AND c.project_id IS NULL
      AND c.created_by IS DISTINCT FROM current_user_id()
      AND NOT EXISTS (
        SELECT 1 FROM resource_shares s
        WHERE s.resource_type = 'conversation' AND s.resource_id = c.id
          AND s.organization_id = c.organization_id AND s.subject_user_id = current_user_id()
      )
  )
$$;
--> statement-breakpoint
COMMENT ON FUNCTION personal_conversation_hidden(text) IS
  'True when the conversation is a chat without a project that the acting person neither created nor holds a grant on, and no system reader acts (ADR-0193). Reads past the conversations policy.';
--> statement-breakpoint
SELECT secure_table('conversations',
  'organization_id = current_org() AND (project_id IS NULL OR EXISTS (SELECT 1 FROM projects p WHERE p.id = project_id AND p.organization_id = current_org())) AND (project_id IS NOT NULL OR created_by = current_user_id() OR current_system_reader() IS NOT NULL OR EXISTS (SELECT 1 FROM resource_shares s WHERE s.resource_type = ''conversation'' AND s.resource_id = conversations.id AND s.organization_id = current_org() AND s.subject_user_id = current_user_id()))');
