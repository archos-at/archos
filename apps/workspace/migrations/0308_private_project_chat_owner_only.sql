-- 0308: a private chat in a project is its owner's too (ADR-0193, amendment
-- „A private chat is read by its owner, in a project too“; KAN-87).
--
-- 0269 held a chat without a project to its creator, its grantees and a named
-- system reader, and left every chat in a project on the organization's
-- policy. Every new chat in a project starts `private`, and the application
-- shows it to its creator and grantees only (`visibleConversationsWhere`,
-- `resolveResourceAccess`), but the database let any colleague of the office
-- read it. Now the database holds it as it holds a chat without a project.
--
-- ## Which chats
--
-- A chat is held to its people when
--
--   project_id IS NULL OR visibility = 'private'
--
-- in the policy on `conversations` and in `personal_conversation_hidden`, so
-- every table that asks it (0269 lists them: messages, read marks, restricted
-- records, answer contexts, asks, votes, session attachments and, through
-- `personal_document_hidden`, their versions and search rows) follows without
-- a policy of its own changing. A chat in a project with `visibility =
-- 'project'` (or an old `organization`) keeps the organization's policy: the
-- project team reads it, and a job's chat is one of those.
--
-- ## Who reads it
--
-- Its creator, a person with a grant on it in `resource_shares`, and a context
-- that names a system reader (`SYSTEM_READERS` in `bff/db/tenant-context.ts`).
-- A project administrator reads it as the application lets them: not at all
-- unless they hold a grant. The platform role reads past every policy, as before.
--
-- ## Sharing and taking it back
--
-- Turning a chat from `private` to `project` or back is an update of
-- `visibility`, which 0261's trigger counts in `audience_version`. Only its
-- owner may do it (`setResourceVisibility` asks for the owner role), and the
-- owner reads the row before and after. A grant written or removed on a
-- private project chat bumps it as 0269 does for a chat without a project,
-- past the policy for a grantee who removes their own grant.
--
-- ## A legal hold sees every chat
--
-- `legal_hold_blocks` ran as its caller, so a hold on a project, on a person
-- or on an attachment no longer covered a private chat the caller cannot read,
-- and answered „not held“ for it. A hold has to fail closed whoever asks: the
-- function now reads past the policies (SECURITY DEFINER) within the
-- organization it is asked about, and refuses a tenant context that asks about
-- another organization. The platform role sets no organization and asks for
-- any.
--
-- Idempotent: the functions are replaced whole and the policy installed whole
-- by `secure_table`.
CREATE OR REPLACE FUNCTION personal_conversation_hidden(conversation text) RETURNS boolean
  LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT current_system_reader() IS NULL AND EXISTS (
    SELECT 1 FROM conversations c
    WHERE c.id = conversation AND c.organization_id = current_org()
      AND (c.project_id IS NULL OR c.visibility = 'private')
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
  'True when the conversation is a chat without a project or a private one in a project, that the acting person neither created nor holds a grant on, and no system reader acts (ADR-0193, 0269, 0308). Reads past the conversations policy.';
--> statement-breakpoint
SELECT secure_table('conversations',
  'organization_id = current_org() AND (project_id IS NULL OR EXISTS (SELECT 1 FROM projects p WHERE p.id = project_id AND p.organization_id = current_org())) AND ((project_id IS NOT NULL AND visibility <> ''private'') OR created_by = current_user_id() OR current_system_reader() IS NOT NULL OR EXISTS (SELECT 1 FROM resource_shares s WHERE s.resource_type = ''conversation'' AND s.resource_id = conversations.id AND s.organization_id = current_org() AND s.subject_user_id = current_user_id()))');
--> statement-breakpoint
CREATE OR REPLACE FUNCTION legal_hold_blocks(
  p_entity_type text,
  p_entity_id text,
  p_organization_id text
) RETURNS boolean
  LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  uuid_shape constant text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
BEGIN
  IF current_org() IS NOT NULL AND current_org() IS DISTINCT FROM p_organization_id THEN
    RAISE EXCEPTION 'a legal hold of % is asked from %', p_organization_id, current_org()
      USING ERRCODE = 'insufficient_privilege';
  END IF;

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
  'Whether an active legal hold covers erasing this entity: a hold on it, on what contains it, on what it contains, on its creator (custodian hold), or on its organization. Reads past the row policies within p_organization_id, whoever asks (0308). The one predicate the BFF, the purger and the delete triggers share (migration 0093).';
--> statement-breakpoint
REVOKE ALL ON FUNCTION legal_hold_blocks(text, text, text) FROM PUBLIC;
--> statement-breakpoint
DO $$ BEGIN
  EXECUTE format('GRANT EXECUTE ON FUNCTION legal_hold_blocks(text, text, text) TO %I, %I', rls_role('rw'), rls_role('platform'));
END $$;
