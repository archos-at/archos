-- 0432: when the person last picked or changed something in a running CAD program. Where a project is open in two
-- windows, on one computer or on two, the one used last is meant, not the one that happened to report last.
ALTER TABLE "cad_instances" ADD COLUMN IF NOT EXISTS "used_at" timestamptz NOT NULL DEFAULT now();
