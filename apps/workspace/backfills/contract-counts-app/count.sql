-- drop after release 2027-W02: read-only. What the next contraction would delete, or still has to read.

SELECT store, rows FROM (
  SELECT 1 AS n, 'change marks not yet moved out of the annotations' AS store, count(*) AS rows
    FROM document_annotations a
    WHERE a.kind = 'change' AND NOT EXISTS (SELECT 1 FROM revision_changes c WHERE c.from_annotation_id = a.id)
  UNION ALL SELECT 2, 'saved model views without a camera', count(*)
    FROM annotation_viewpoints v JOIN bim_models m ON m.document_id = v.document_id
    WHERE v.camera IS NULL
  UNION ALL SELECT 3, 'old names in answer metadata', count(*)
    FROM messages
    WHERE jsonb_path_exists(metadata, '$.**.kind ? (@=="hinweis"||@=="achtung"||@=="frist"||@=="tipp")')
       OR jsonb_path_exists(metadata, '$.**.status ? (@=="erfuellt"||@=="nicht_erfuellt"||@=="nicht_anwendbar"||@=="offen")')
       OR jsonb_path_exists(metadata, '$.**.grounding ? (@=="belegt"||@=="abgeleitet"||@=="offen")')
       OR jsonb_path_exists(metadata, '$.**.punkt')
       OR jsonb_path_exists(metadata, '$.**.degradedReasons[*] ? (@=="grundlage_unread")')
  UNION ALL SELECT 4, 'plan_checks', count(*)
    FROM plan_checks
  UNION ALL SELECT 5, 'plan_check_documents', count(*)
    FROM plan_check_documents
  UNION ALL SELECT 6, 'plan_check_points', count(*)
    FROM plan_check_points
  UNION ALL SELECT 7, 'plan_check_findings', count(*)
    FROM plan_check_findings
  UNION ALL SELECT 8, 'plan_check_not_raised', count(*)
    FROM plan_check_not_raised
  UNION ALL SELECT 9, 'old place names in project set-ups', count(*)
    FROM project_intakes WHERE location ? 'bundesland' OR location ? 'gemeinde'
  UNION ALL SELECT 10, 'old names in project briefs', count(*)
    FROM projects p, LATERAL (
      SELECT jsonb_object_keys(coalesce(p.profile->'facts','{}') || coalesce(p.profile->'assumptions','{}') || coalesce(p.profile->'goals','{}')) k
      UNION ALL SELECT jsonb_array_elements_text(coalesce(p.profile->'unknowns','[]'))) x
    WHERE x.k ~ '@bw[0-9]' OR split_part(x.k, '@', 1) IN (
      'abweichender_bebauungsplan', 'altlast', 'anbau_grundgrenze', 'anzahl_betten', 'anzahl_einheiten', 'anzahl_kinder', 'arbeitnehmer', 'arbeitsstaette', 'aufzug', 'baufluchtlinien', 'baujahr_bestand', 'baumbestand', 'bauweise', 'bauweise_beschreibung', 'bauwerk_name', 'bauwerkstyp', 'bebauungsdichte', 'bebauungsplan', 'bebauungsplan_besonderes', 'bebauungsweise', 'bestand_bgf_oberirdisch', 'bestand_fluchtniveau_m', 'bestand_geschosse_oberirdisch', 'bestand_geschosse_unterirdisch', 'bestand_massnahmen', 'bestand_neubau', 'bestand_nutzung', 'bestandsalter', 'betriebsanlage', 'bgf_oberirdisch', 'bildung_typ', 'brandlast', 'brandschutz_anlagen', 'bundesland', 'denkmalschutz', 'e_ladepunkte', 'einheiten_ueber_400', 'einkaufszentrum', 'errichtungsstatus', 'erschliessung', 'fernwaerme', 'fernwaerme_status', 'fernwaerme_zone', 'feuerstaetten', 'flaechenwidmung', 'flaechenwidmung_orig', 'fluchtlinie', 'fluchtniveau', 'fluchtniveau_m', 'foerderung', 'gaestebetten', 'garagenflaeche', 'garagenlage', 'gebaeudeklasse', 'gebaeudestellung', 'gefaehrliche_stoffe', 'gefahrenzonen', 'geschosse_oberirdisch', 'geschosse_unterirdisch', 'gesundheit_typ', 'groessere_renovierung', 'grundgrenze', 'grundstueck_ez', 'grundstuecksflaeche', 'hauptnutzung', 'hohe_gebaeude_details', 'kanal', 'kleingartengebiet', 'konditionierung', 'kontext_beschreibung', 'kontext_grundstueck', 'kontext_konflikte', 'kontext_sonderloesungen', 'kontext_sonstiges', 'kontext_ziele', 'kuehlung', 'laermsituation', 'lueftung', 'max_gebaeudehoehe', 'ne_unter_400', 'nutzungen', 'nutzungseinheiten', 'oib_ausgabe', 'personen_max', 'projektphase', 'publikumsverkehr', 'rueckbaukonzept', 'schutzgebiet', 'schutzzone', 'schutzzone_altstadt', 'sicherheitskategorie', 'standort_adresse', 'standort_details', 'stellplaetze', 'stellplatz_relevant', 'stellplatzregulativ', 'technik_beschreibung', 'technik_weitere', 'tierhaltung', 'tragstruktur_eingriff', 'trinkwasser', 'verabreichungsplaetze', 'verkaufsflaeche', 'versickerung', 'vorhabensart', 'waermeversorgung', 'wasserrecht', 'widmung', 'wohneinheiten', 'wohnform', 'zertifizierung', 'zone_flaeche', 'zone_lage', 'zufahrt_feuerwehr', 'zugang_drei_seiten')
  UNION ALL SELECT 11, 'old names in the prompt view of project briefs', count(*)
    FROM projects
    WHERE profile_prompt_view ~ '(^|\n)- (bundesland|gebaeudeklasse|bauweise|nutzungen|vorhabensart)'
  UNION ALL SELECT 12, 'old document roles', count(*)
    FROM document_roles
    WHERE scope_instance_id ~ '^bw[0-9]' OR role IN ('bebauungsplan','flaechenwidmungsplan','grundbuchauszug','lageplan','bestandsplan',
      'foto_bestand','gutachten_baugrund','gutachten_laerm','gutachten_schadstoffe','vorentwurf_studie','behoerdenkorrespondenz',
      'vorbescheid','sonstige_projektgrundlage')
  UNION ALL SELECT 13, 'old names among dismissed set-up facts', count(*)
    FROM project_intakes
    WHERE jsonb_path_exists(dismissed, '$[*].key ? (@ like_regex "^(bundesland|gebaeudeklasse|bauweise|nutzungen|vorhabensart)")')
  UNION ALL SELECT 14, 'old names in stored runs', count(*)
    FROM messages
    WHERE jsonb_path_exists(metadata, '$.run_ledger.**.status ? (@=="angelegt"||@=="laeuft"||@=="wartet"||@=="fertig"||@=="fehlgeschlagen"||@=="abgebrochen"||@=="unterbrochen")')
       OR jsonb_path_exists(metadata, '$.run_ledger.**.phase ? (@=="planen"||@=="recherchieren"||@=="pruefen"||@=="schreiben"||@=="abgelegt")')
       OR jsonb_path_exists(metadata, '$.**.grundlage') OR jsonb_path_exists(metadata, '$.**.ausgeschlossen')
  UNION ALL SELECT 15, 'old names in the text of an answer', count(*)
    FROM messages WHERE content ~ '"(grundlage|ausgeschlossen|unterlagen|kurzpruefung|gutachten|pruefbericht|aktenvermerk|vergleich|checkliste|bericht)"'
  UNION ALL SELECT 16, 'inbox items under the old waiting key', count(*)
    FROM inbox_items WHERE group_key LIKE 'job.waiting%'
  UNION ALL SELECT 17, 'released sources with retired lookup keys', count(*)
    FROM knowledge_records r JOIN knowledge_source_revisions s ON s.revision_id = r.head_revision_id
    WHERE r.type = 'source' AND jsonb_path_exists(s.config, '$.lookup ? (exists(@.search_guidance) || exists(@.case_law_signals) || exists(@.collections[*].guide) || exists(@.collections[*].plannable) || exists(@.territory.fact_keys) || exists(@.territory.fact_values))')
  UNION ALL SELECT 18, 'open proposals under an old operation name', count(*)
    FROM proposed_changes
    WHERE kind = 'operation' AND status = 'proposed' AND payload->>'operation' IN (
      'job-list', 'job-get', 'job-create', 'job-update', 'job-delete', 'job-run', 'job-run-list', 'task-run-list', 'task-review', 'run-get', 'run-cancel', 'document-quarantine-release', 'document-quarantine-release-request', 'project-document-list', 'office-shelf-document-list', 'office-shelf-document-summary', 'office-shelf-document-lookup', 'office-shelf-document-name-probe', 'office-shelf-document-revision-probe', 'office-shelf-document-search', 'document-search', 'office-shelf-document-upload', 'office-shelf-document-delete', 'document-version-file-get', 'piloti-ask-create', 'piloti-ask-get', 'piloti-ask-cancel', 'piloti-change-undo')
) AS counts ORDER BY n;
