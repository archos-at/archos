-- 0340: the agent's bytes on its own document are cleared as written; a
-- person's bytes on it wait for screening, as on a person's own document.
--
-- ## Why
--
-- Visibility exempted every agent-authored row from screening. Since a person
-- may upload the next version of a document the agent filed, or replace the
-- text of its draft, those bytes sat under an agent row unscreened and every
-- member could open them while the check ran. The predicate now asks every
-- row for `screened_hash = content_hash`; the web app writes `screened_hash`
-- when the agent supplies the bytes, and screening writes it for a person's.
--
-- ## What it writes
--
-- Rows written before carry no such stamp. An agent document is stamped with
-- its current bytes unless they are a person's upload (`origin = 'upload'` on
-- its published version), which keeps waiting for its verdict. Its versions
-- are stamped the same way, uploads excepted. A draft whose text a person
-- replaced cannot be told from the agent's on these rows; it stays open, as it
-- was before.
--
-- ## Rollout and rollback
--
-- Data only, idempotent: a second run finds nothing to write. The down leaves
-- the stamps: the build of before does not read `screened_hash` on an agent
-- document, and screening writes the same value when it passes the bytes.
UPDATE "documents" d
   SET "screened_hash" = d."content_hash"
 WHERE d."authored_by" <> 'user'
   AND d."screened_hash" IS DISTINCT FROM d."content_hash"
   AND NOT EXISTS (
         SELECT 1
           FROM "document_versions" v
          WHERE v."id" = d."published_version_id"
            AND v."origin" = 'upload'
       );

UPDATE "document_versions" v
   SET "screened_hash" = v."content_hash"
  FROM "documents" d
 WHERE d."id" = v."document_id"
   AND d."authored_by" <> 'user'
   AND v."origin" <> 'upload'
   AND v."content_hash" IS NOT NULL
   AND v."screened_hash" IS DISTINCT FROM v."content_hash";
