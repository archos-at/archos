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
-- Idempotent: the function is replaced whole and the policy installed whole by
-- `secure_table`.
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
