-- One project with folders and documents, both shelves and four more projects, for `local-stack.sh measure`.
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
