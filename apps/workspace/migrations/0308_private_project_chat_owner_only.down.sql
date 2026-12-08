-- Undo 0308: back to 0269. No ORDER: the frontend reads the same either way.
--
-- Not lossy: no row is written or deleted. A private chat in a project is the
-- organization's again at the database; a chat without a project stays its
-- owner's. The legal hold runs as its caller again.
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
--> statement-breakpoint
CREATE OR REPLACE FUNCTION legal_hold_blocks(
  p_entity_type text,
  p_entity_id text,
  p_organization_id text
) RETURNS boolean
  LANGUAGE plpgsql STABLE AS $$
DECLARE
  uuid_shape constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM legal_holds h
    WHERE h.released_at IS NULL AND h.organization_id = p_organization_id
  ) THEN
    RETURN false;
  END IF;

  IF p_entity_type = 'organization' THEN
    RETURN true;
  END IF;

  IF EXISTS (
    SELECT 1 FROM legal_holds h
    WHERE h.released_at IS NULL
      AND h.organization_id = p_organization_id
      AND (
        (h.entity_type = 'organization' AND h.entity_id = p_organization_id)
        OR (h.entity_type = p_entity_type AND h.entity_id = p_entity_id)
      )
  ) THEN
    RETURN true;
  END IF;

  IF p_entity_type = 'document' THEN
    IF p_entity_id !~ uuid_shape THEN RETURN false; END IF;
    RETURN EXISTS (
      SELECT 1
      FROM documents d
      JOIN legal_holds h
        ON h.released_at IS NULL
       AND h.organization_id = p_organization_id
       AND (
         (h.entity_type = 'project' AND h.entity_id = d.project_id::text)
         OR (h.entity_type = 'conversation' AND h.entity_id = d.conversation_id)
         OR (h.entity_type = 'user' AND h.entity_id = d.created_by)
         OR (
           h.entity_type = 'folder' AND d.folder_id IS NOT NULL
           AND h.entity_id IN (SELECT a::text FROM folder_ancestry(d.folder_id) a)
         )
       )
      WHERE d.id = p_entity_id::uuid AND d.organization_id = p_organization_id
    );
  END IF;

  IF p_entity_type = 'folder' THEN
    IF p_entity_id !~ uuid_shape THEN RETURN false; END IF;
    RETURN EXISTS (
      SELECT 1
      FROM legal_holds h
      WHERE h.released_at IS NULL
        AND h.organization_id = p_organization_id
        AND (
          (
            h.entity_type = 'folder'
            AND h.entity_id IN (
              SELECT s::text FROM folder_subtree(p_entity_id::uuid) s
              UNION
              SELECT a::text FROM folder_ancestry(p_entity_id::uuid) a
            )
          )
          OR (
            h.entity_type = 'project'
            AND h.entity_id = (SELECT f.project_id::text FROM project_folders f WHERE f.id = p_entity_id::uuid)
          )
          OR (
            h.entity_type IN ('document', 'user')
            AND EXISTS (
              SELECT 1 FROM documents d
              WHERE d.organization_id = p_organization_id
                AND d.folder_id IN (SELECT folder_subtree(p_entity_id::uuid))
                AND (
                  (h.entity_type = 'document' AND h.entity_id = d.id::text)
                  OR (h.entity_type = 'user' AND h.entity_id = d.created_by)
                )
            )
          )
        )
    );
  END IF;

  IF p_entity_type = 'conversation' THEN
    RETURN EXISTS (
      SELECT 1
      FROM conversations c
      JOIN legal_holds h
        ON h.released_at IS NULL
       AND h.organization_id = p_organization_id
       AND (
         (h.entity_type = 'project' AND h.entity_id = c.project_id::text)
         OR (h.entity_type = 'user' AND h.entity_id = c.created_by)
       )
      WHERE c.id = p_entity_id AND c.organization_id = p_organization_id
    ) OR EXISTS (
      SELECT 1
      FROM documents d
      JOIN legal_holds h
        ON h.released_at IS NULL
       AND h.organization_id = p_organization_id
       AND (
         (h.entity_type = 'document' AND h.entity_id = d.id::text)
         OR (h.entity_type = 'user' AND h.entity_id = d.created_by)
       )
      WHERE d.conversation_id = p_entity_id AND d.organization_id = p_organization_id
    );
  END IF;

  IF p_entity_type = 'project' THEN
    IF p_entity_id !~ uuid_shape THEN RETURN false; END IF;
    RETURN EXISTS (
      SELECT 1
      FROM conversations c
      JOIN legal_holds h
        ON h.released_at IS NULL
       AND h.organization_id = p_organization_id
       AND (
         (h.entity_type = 'conversation' AND h.entity_id = c.id)
         OR (h.entity_type = 'user' AND h.entity_id = c.created_by)
       )
      WHERE c.project_id = p_entity_id::uuid AND c.organization_id = p_organization_id
    ) OR EXISTS (
      SELECT 1
      FROM documents d
      JOIN legal_holds h
        ON h.released_at IS NULL
       AND h.organization_id = p_organization_id
       AND (
         (h.entity_type = 'document' AND h.entity_id = d.id::text)
         OR (h.entity_type = 'user' AND h.entity_id = d.created_by)
       )
      WHERE d.organization_id = p_organization_id
        AND (
          d.project_id = p_entity_id::uuid
          OR d.conversation_id IN (
            SELECT c.id FROM conversations c
            WHERE c.project_id = p_entity_id::uuid AND c.organization_id = p_organization_id
          )
        )
    ) OR EXISTS (
      SELECT 1
      FROM project_folders f
      JOIN legal_holds h
        ON h.released_at IS NULL
       AND h.organization_id = p_organization_id
       AND h.entity_type = 'folder'
       AND h.entity_id = f.id::text
      WHERE f.project_id = p_entity_id::uuid
    );
  END IF;

  RETURN false;
END
$$;
--> statement-breakpoint
COMMENT ON FUNCTION legal_hold_blocks(text, text, text) IS
  'Whether an active legal hold covers erasing this entity: a hold on it, on what contains it, on what it contains, on its creator (custodian hold), or on its organization. Folders since 0115. The one predicate the BFF, the purger and the delete triggers share (migration 0093).';
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION legal_hold_blocks(text, text, text) TO PUBLIC;
