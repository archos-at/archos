-- One project with folders, documents, waiting mails and a chat, both shelves and four more projects, for `local-stack.sh measure`.
INSERT INTO user_preferences (workos_user_id, prefs)
VALUES ('user_01LOCALANNA000000000000000', '{"tourWelcomeSeenAt": "2026-12-01T08:00:00Z", "tourProjectSeenAt": "2026-12-01T08:00:00Z"}')
ON CONFLICT (workos_user_id) DO UPDATE SET prefs = user_preferences.prefs || EXCLUDED.prefs;

DO $$
DECLARE
  office text := 'org_01LOCALOFFICE0000000000000';
  anna text := 'user_01LOCALANNA000000000000000';
  project uuid;
  collection text := 'proj_' || gen_random_uuid();
  folder uuid;
  title text;
BEGIN
  IF EXISTS (SELECT 1 FROM projects WHERE organization_id = office AND name = 'Messprojekt Lindengasse') THEN RETURN; END IF;

  INSERT INTO projects (organization_id, name, created_by, collection_name, workos_resource_id)
  VALUES (office, 'Messprojekt Lindengasse', anna, collection, 'local_measure') RETURNING id INTO project;
  FOREACH title IN ARRAY ARRAY['Schulzubau Meidling', 'Sanierung Amtshaus', 'Dachausbau Neubaugasse', 'Kindergarten Aspern'] LOOP
    INSERT INTO projects (organization_id, name, created_by, collection_name, workos_resource_id)
    VALUES (office, title, anna, 'proj_' || gen_random_uuid(), 'local_' || substr(md5(title), 1, 10))
    ON CONFLICT (workos_resource_id) DO NOTHING;
  END LOOP;

  FOREACH title IN ARRAY ARRAY['01 Einreichung', '02 Ausführungsplanung', '03 Gutachten', '04 Bescheide', '05 Korrespondenz'] LOOP
    INSERT INTO project_folders (organization_id, project_id, name, path, scope)
    VALUES (office, project, title, title, 'project') RETURNING id INTO folder;
    INSERT INTO documents (organization_id, project_id, created_by, filename, collection_name, file_size, content_type, status, folder_id, file_id)
    SELECT office, project, anna, format('%s_Plan_%s_Index_%s.pdf', replace(title, ' ', '_'), 100 + i, chr(64 + i)),
      collection, 400000 * i, 'application/pdf', 'completed', folder, gen_random_uuid()
    FROM generate_series(1, 6) AS i;
  END LOOP;

  INSERT INTO documents (organization_id, project_id, created_by, filename, collection_name, file_size, content_type, status, file_id)
  SELECT office, project, anna, format('Brandschutzkonzept_%s.pdf', i), collection, 300000 * i, 'application/pdf', 'completed', gen_random_uuid()
  FROM generate_series(1, 14) AS i;
  INSERT INTO documents (organization_id, created_by, filename, collection_name, file_size, content_type, status, scope, file_id)
  SELECT office, anna, format('Bürostandard_Detail_%s.pdf', i), 'office_' || office, 500000, 'application/pdf', 'completed', 'office_shelf', gen_random_uuid()
  FROM generate_series(1, 12) AS i
  ON CONFLICT DO NOTHING;
  INSERT INTO documents (organization_id, created_by, filename, collection_name, file_size, content_type, status, scope, owner_user_id, file_id)
  SELECT office, anna, format('Notiz_%s.pdf', i), 'personal_' || anna, 500000, 'application/pdf', 'completed', 'personal', anna, gen_random_uuid()
  FROM generate_series(1, 12) AS i
  ON CONFLICT DO NOTHING;
END $$;

DO $$
DECLARE
  office text := 'org_01LOCALOFFICE0000000000000';
  project uuid := (SELECT id FROM projects WHERE organization_id = 'org_01LOCALOFFICE0000000000000' AND name = 'Messprojekt Lindengasse');
  address uuid;
  mail uuid;
  subject text;
  nth int := 0;
BEGIN
  IF EXISTS (SELECT 1 FROM inbound_mail_addresses WHERE project_id = project) THEN RETURN; END IF;

  INSERT INTO inbound_mail_addresses (organization_id, project_id, token, slug, created_by)
  VALUES (office, project, 'messprojekta', 'lindengasse', 'user_01LOCALANNA000000000000000') RETURNING id INTO address;
  INSERT INTO task_definitions (organization_id, project_id, kind, title, plan, requester_user_id, trigger, schedule_cron, schedule_timezone, next_run_at)
  SELECT office, project, 'deep-research', title, '{"prompt": "Fasse die Woche zusammen", "skill": {}, "dataSources": null}',
    'user_01LOCALANNA000000000000000', 'schedule', '0 9 * * 1', 'Europe/Vienna', now() + interval '7 days'
  FROM unnest(ARRAY['Wochenbericht', 'Offene Fristen prüfen', 'Planstände abgleichen']) AS title;
  FOREACH subject IN ARRAY ARRAY['Statik Dachgeschoss, Index C', 'Bescheid MA 37', 'Protokoll Baubesprechung 14', 'Angebot Fenster',
    'Bodengutachten Nachtrag', 'Leitungsauskunft Wiener Netze', 'Rückfrage Brandschutz', 'Terminplan KW 3'] LOOP
    nth := nth + 1;
    INSERT INTO inbound_mails (organization_id, project_id, address_id, status, delivery_key, raw_size_bytes, raw_file_id, read_file_id,
      raw_scan_status, raw_scanned_at, sender_address, sender_name, subject, base_subject, sender_trust, sender_class, sender_reason,
      signer_domain, message_id, participant_domains, sent_at, received_at, expires_at)
    VALUES (office, project, address, 'waiting', encode(sha256(subject::bytea), 'hex'), 2048, gen_random_uuid(), gen_random_uuid(),
      'clean', now(), format('planer%s@fachplaner.example', nth), format('Fachplaner %s', nth), subject, lower(subject),
      'external_verified', 'external', 'dkim_pass', 'fachplaner.example', format('<mess-%s@fachplaner.example>', nth),
      '{fachplaner.example}', now() - nth * interval '5 hours', now() - nth * interval '5 hours', now() + interval '30 days')
    RETURNING id INTO mail;
    INSERT INTO inbound_mail_parts (organization_id, project_id, mail_id, position, kind, content_type, size_bytes, sha256, scan_status)
    VALUES (office, project, mail, 0, 'message', 'text/plain', 120, repeat('a', 64), 'not_applicable');
    INSERT INTO inbound_mail_parts (organization_id, project_id, mail_id, position, kind, filename, content_type, size_bytes, sha256, file_id, scan_status, scanned_at)
    SELECT office, project, mail, i, 'attachment', format('Beilage_%s_%s.pdf', nth, i), 'application/pdf', 100000 * i, repeat('b', 64), gen_random_uuid(), 'clean', now()
    FROM generate_series(1, 3) AS i;
  END LOOP;
END $$;

DO $$
DECLARE
  office text := 'org_01LOCALOFFICE0000000000000';
  chat text := 's_local_measure';
  turn int;
BEGIN
  IF EXISTS (SELECT 1 FROM conversations WHERE id = chat) THEN RETURN; END IF;

  INSERT INTO conversations (id, organization_id, created_by, title, project_id)
  SELECT chat, office, 'user_01LOCALANNA000000000000000', 'Fluchtwege', id FROM projects WHERE organization_id = office AND name = 'Messprojekt Lindengasse';
  FOR turn IN 1..4 LOOP
    INSERT INTO messages (conversation_id, organization_id, role, content, metadata, author_user_id, created_at)
    VALUES
      (chat, office, 'user', format('Welche Fluchtweglänge gilt im Fall %s?', turn), '{"messageType": "user"}', 'user_01LOCALANNA000000000000000', now() - interval '1 day' + turn * interval '1 minute'),
      (chat, office, 'assistant', repeat(E'### Fluchtweg\n\nBis zu einem sicheren Ort sind es höchstens 40 m, gemessen entlang der Gehlinie.\n\n| Fall | Länge |\n|---|---|\n| Wohnung | 40 m |\n| Büro | 40 m |\n\n', 4),
        '{"messageType": "agent_response", "answerMeta": {"v": 1, "kind": "direct"}}', NULL, now() - interval '1 day' + turn * interval '1 minute' + interval '20 seconds');
  END LOOP;
END $$;
