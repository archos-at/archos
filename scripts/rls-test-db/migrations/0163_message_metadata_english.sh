# shellcheck shell=bash
# Migration 0163: the names stored in a message's metadata become English, and
# the DOWN.
#
# On a database of its own, migrated to whatever precedes 0163, seeded with one
# assistant message that holds every family the migration rewrites in its OLD
# spelling (findings, a callout, the run ledger, citations, the Herleitung's
# lanes and locator event, quote stamps, cards and a surface), one that is
# already English, and one with an old-looking word on a path the migration does
# not own. The up rewrites exactly the first, a second run changes nothing, the
# down restores the old spellings byte for byte on those paths, and the up
# re-applies twice.
echo "==> verifying the 0163 message metadata names and their down migration on grid_msgnames"
migrate_before grid_msgnames 0163_message_metadata_english
sql_in grid_msgnames <<'SQL'
INSERT INTO conversations (id, organization_id, created_by) VALUES ('s_0162', 'org_0162', 'user_1');
INSERT INTO messages (id, conversation_id, organization_id, role, content, metadata) VALUES
  ('a0000000-0000-4000-8000-000000000162', 's_0162', 'org_0162', 'assistant', 'Bericht', '{
    "findings": {"v": 1, "items": [
      {"requirement": "R", "status": "nicht_erfuellt", "grounding": "abgeleitet"},
      {"requirement": "S", "status": "offen", "grounding": "offen"},
      {"requirement": "T", "grounding": "belegt"}]},
    "answerMeta": {"v": 1, "callout": {"kind": "frist", "text": "Binnen sechs Wochen."}},
    "run_ledger": {"runId": "r1", "status": "laeuft",
      "phases": [{"phase": "planen", "startedAt": "2026-01-01T00:00:00.000Z", "endedAt": "2026-01-01T00:01:00.000Z"},
                 {"phase": "recherchieren", "startedAt": "2026-01-01T00:01:00.000Z"}],
      "steps": [{"id": "runde-1", "phase": "recherchieren", "intent": "x", "startedAt": "2026-01-01T00:01:00.000Z", "docs": []}],
      "error": {"reason": "x", "completedBefore": ["planen"]},
      "grundlage": [{"name": "a.pdf", "loci": []}],
      "startedAt": "2026-01-01T00:00:00.000Z", "updatedAt": "2026-01-01T00:01:00.000Z"},
    "citations": {"v": 1, "sources": [
      {"content": "c", "kind": "baurecht", "lane": "baurecht_oib_leitfaden", "binding_status": "verbindlich_erklaert", "rank": "landesgesetz", "punkt": "3.5.2", "shelf": "archiv"},
      {"content": "d", "kind": "projekt", "lane": "projekt", "binding_status": "unbekannt"}]},
    "provenance": {"degradedReasons": ["grundlage_unread", "no_report_file"],
      "thinkingSteps": [
        {"id": "s1", "userMessageId": "u", "kind": "sources", "traceLanes": [{"key": "buero_piloti", "label": "x", "kind": "buero", "hitCount": 1, "sources": [], "signal": "office"}]},
        {"id": "s2", "userMessageId": "u", "kind": "retrieval", "turnEvent": {"key": "status.retrieval.punkt", "values": {"document": "D", "punkt": "3.1"}}},
        {"id": "s3", "userMessageId": "u", "kind": "retrieval", "turnEvent": {"key": "status.retrieval.plain", "values": {"punkt": "kept"}}}],
      "retrievalLedger": [{"index": 0, "key": "status.retrieval.punkt"}],
      "quoteStamps": [{"text": "q", "status": "verbatim", "punkt": "3.1"}]},
    "cards": [
      {"type": "fire_access_plan", "aufstellflaeche": {"width": 1}, "gebaeudeklasse": "GK 4"},
      {"type": "guardrail_check", "context": "dachterrasse"},
      {"type": "building_section", "markers": [{"label": "F", "height_m": 1, "kind": "fluchtniveau"}, {"label": "G", "height_m": 2, "kind": "threshold"}]},
      {"type": "document_draft", "path": "/entwuerfe/a.md"},
      {"type": "document_grid", "documents": [{"file_name": "a", "source": "buero"}]},
      {"type": "surface", "components": [{"id": "root", "component": "Column", "children": ["g"]}, {"id": "g", "component": "guardrail_check", "context": "balkon"}, {"id": "t", "component": "Text", "text": "x"}]},
      {"type": "calculation", "title": "bleibt", "status": "offen"}]
  }'),
  ('a0000000-0000-4000-8000-000000000163', 's_0162', 'org_0162', 'assistant', 'Neu', '{
    "findings": {"v": 1, "items": [{"requirement": "R", "status": "open", "grounding": "open"}]},
    "run_ledger": {"runId": "r2", "status": "done", "phases": [{"phase": "filed", "startedAt": "2026-01-01T00:00:00.000Z"}], "steps": [], "startedAt": "2026-01-01T00:00:00.000Z", "updatedAt": "2026-01-01T00:00:00.000Z"},
    "citations": {"v": 1, "sources": [{"content": "c", "kind": "building_law", "lane": "building_law_oib", "clause": "3.5.2"}]}
  }'),
  ('a0000000-0000-4000-8000-000000000164', 's_0162', 'org_0162', 'assistant', 'Fremd', '{
    "note": {"status": "offen", "kind": "baurecht"},
    "cards": [{"type": "calculation", "title": "Rechenweg", "kind": "projekt", "status": "erfuellt"}]
  }'),
  ('a0000000-0000-4000-8000-000000000165', 's_0162', 'org_0162', 'user', 'Frage', NULL);
INSERT INTO citation_events (organization_id, conversation_id, turn_id, agent, kind, severity, detail) VALUES
  ('org_0162', 's_0162', 't1', 'shallow', 'turn_verified', 'info', '{"lanes": {"baurecht_oib": 2, "projekt": 1, "web": 3}, "origins": {"kb": 3}}');
SQL
OLD_0162=$(cat <<'SQL'
SELECT md5(string_agg(coalesce(metadata::text, '-'), '|' ORDER BY id)) FROM messages WHERE id <> 'a0000000-0000-4000-8000-000000000163'
SQL
)
BEFORE_0162=$($PGBIN/psql -h "$WORKDIR" -p "$PORT" -U grid_app_owner -d grid_msgnames -tAc "$OLD_0162")
apply_in grid_msgnames 0163_message_metadata_english.sql
M_0162="SELECT metadata FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000162'"
check_in grid_msgnames "SELECT (metadata @> '{\"findings\": {\"items\": [{\"status\": \"not_met\", \"grounding\": \"derived\"}, {\"status\": \"open\", \"grounding\": \"open\"}, {\"grounding\": \"sourced\"}]}}')::text FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000162'" "true" "0163 rewrites a finding's status and grounding"
check_in grid_msgnames "SELECT metadata #>> '{answerMeta,callout,kind}' FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000162'" "deadline" "0163 rewrites a callout kind"
check_in grid_msgnames "SELECT (metadata #>> '{run_ledger,status}') || ',' || (metadata #>> '{run_ledger,phases,0,phase}') || ',' || (metadata #>> '{run_ledger,phases,1,phase}') || ',' || (metadata #>> '{run_ledger,steps,0,phase}') || ',' || (metadata #>> '{run_ledger,error,completedBefore,0}') FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000162'" "running,planning,researching,researching,planning" "0163 rewrites the run ledger's status and phases"
check_in grid_msgnames "SELECT ((metadata -> 'run_ledger') ? 'grundlage')::text || ',' || (metadata #>> '{run_ledger,basis,0,name}') || ',' || (metadata #>> '{run_ledger,steps,0,id}') FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000162'" "false,a.pdf,runde-1" "0163 renames the ledger's basis key and leaves the step id"
check_in grid_msgnames "SELECT (metadata #>> '{citations,sources,0,kind}') || ',' || (metadata #>> '{citations,sources,0,lane}') || ',' || (metadata #>> '{citations,sources,0,binding_status}') || ',' || (metadata #>> '{citations,sources,0,rank}') || ',' || (metadata #>> '{citations,sources,0,clause}') || ',' || ((metadata #> '{citations,sources,0}') ? 'punkt')::text || ',' || (metadata #>> '{citations,sources,0,shelf}') FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000162'" "building_law,building_law_oib_guide,declared_binding,state_law,3.5.2,false,archiv" "0163 rewrites a citation's kind, lane, binding status, rank and Punkt, and leaves its shelf"
check_in grid_msgnames "SELECT (metadata #>> '{citations,sources,1,kind}') || ',' || (metadata #>> '{citations,sources,1,lane}') || ',' || (metadata #>> '{citations,sources,1,binding_status}') FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000162'" "project,project,unknown" "0163 rewrites a project citation"
check_in grid_msgnames "SELECT (metadata #>> '{provenance,degradedReasons}') FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000162'" '["basis_unread", "no_report_file"]' "0163 rewrites a degraded reason and keeps the others"
check_in grid_msgnames "SELECT (metadata #>> '{provenance,thinkingSteps,0,traceLanes,0,key}') || ',' || (metadata #>> '{provenance,thinkingSteps,0,traceLanes,0,kind}') FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000162'" "office_piloti,office" "0163 rewrites a trace lane's key and kind"
check_in grid_msgnames "SELECT (metadata #> '{provenance,thinkingSteps,1,turnEvent}')::text FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000162'" '{"key": "status.retrieval.clause", "values": {"clause": "3.1", "document": "D"}}' "0163 renames the locator event's key and its value"
check_in grid_msgnames "SELECT (metadata #>> '{provenance,thinkingSteps,2,turnEvent,values,punkt}') FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000162'" "kept" "0163 leaves a value named punkt on another event"
check_in grid_msgnames "SELECT (metadata #>> '{provenance,retrievalLedger,0,key}') || ',' || (metadata #>> '{provenance,quoteStamps,0,clause}') FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000162'" "status.retrieval.clause,3.1" "0163 rewrites the ledger's key and a quote stamp's Punkt"
check_in grid_msgnames "SELECT (metadata #>> '{cards,0,staging_area,width}') || ',' || (metadata #>> '{cards,0,building_class}') || ',' || ((metadata #> '{cards,0}') ? 'aufstellflaeche')::text FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000162'" "1,GK 4,false" "0163 renames a fire access card's fields"
check_in grid_msgnames "SELECT (metadata #>> '{cards,1,context}') || ',' || (metadata #>> '{cards,2,markers,0,kind}') || ',' || (metadata #>> '{cards,2,markers,1,kind}') || ',' || (metadata #>> '{cards,3,path}') || ',' || (metadata #>> '{cards,4,documents,0,source}') FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000162'" "roof_terrace,escape_level,threshold,/drafts/a.md,office" "0163 rewrites a railing context, a section marker, a draft path and a document source"
check_in grid_msgnames "SELECT (metadata #>> '{cards,5,components,1,context}') || ',' || (metadata #>> '{cards,5,components,2,text}') FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000162'" "balcony,x" "0163 rewrites a card inside a surface"
check_in grid_msgnames "SELECT (metadata #> '{cards,6}')::text FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000162'" '{"type": "calculation", "title": "bleibt", "status": "offen"}' "0163 leaves a card it has no rule for"
check_in grid_msgnames "SELECT (metadata #>> '{run_ledger,status}') || ',' || (metadata #>> '{findings,items,0,status}') FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000163'" "done,open" "0163 leaves English metadata alone"
check_in grid_msgnames "SELECT (metadata #> '{note}')::text || (metadata #>> '{cards,0,kind}') || (metadata #>> '{cards,0,status}') FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000164'" '{"kind": "baurecht", "status": "offen"}projekterfuellt' "0163 leaves an old-looking word on a path it does not own"
check_in grid_msgnames "SELECT count(*) FROM messages WHERE metadata IS NULL" "1" "0163 leaves a message without metadata alone"
check_in grid_msgnames "SELECT (SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(detail -> 'lanes') k) FROM citation_events WHERE conversation_id = 's_0162'" "building_law_oib,project,web" "0163 renames the lane keys of a citation event and keeps their counts"
AFTER_ONCE_0162=$($PGBIN/psql -h "$WORKDIR" -p "$PORT" -U grid_app_owner -d grid_msgnames -tAc "$OLD_0162")
apply_in grid_msgnames 0163_message_metadata_english.sql
check_in grid_msgnames "$OLD_0162" "$AFTER_ONCE_0162" "0163 changes nothing the second time"
apply_in grid_msgnames 0163_message_metadata_english.down.sql
check_in grid_msgnames "$OLD_0162" "$BEFORE_0162" "down restores every stored byte of the metadata the migration took"
check_in grid_msgnames "SELECT (SELECT string_agg(k, ',' ORDER BY k) FROM jsonb_object_keys(detail -> 'lanes') k) FROM citation_events WHERE conversation_id = 's_0162'" "baurecht_oib,projekt,web" "down restores a citation event's lane keys"
check_in grid_msgnames "SELECT (metadata #>> '{run_ledger,status}') || ',' || (metadata #>> '{findings,items,0,status}') FROM messages WHERE id = 'a0000000-0000-4000-8000-000000000163'" "fertig,offen" "down turns a message the new build wrote back into German too"
apply_in grid_msgnames 0163_message_metadata_english.sql
apply_in grid_msgnames 0163_message_metadata_english.sql
check_in grid_msgnames "$OLD_0162" "$AFTER_ONCE_0162" "0163 re-applies, twice"
echo "==> 0163 message metadata names and down migration verified"
