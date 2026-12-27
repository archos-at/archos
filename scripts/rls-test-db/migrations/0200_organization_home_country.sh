# shellcheck shell=bash
# Migration 0200: every organization has a row and a home country (ADR-0158,
# design 5.1).
#
# On a database of its own, migrated through 0199: an organization that only
# ever made projects, one with a settings row already, and an id that is not
# a WorkOS organization's. The backfill writes the first a row, gives both AT
# and Europe/Vienna, and leaves the stray id out; the CHECKs hold the shape
# (UTC is a zone too); the down drops both columns, and 0200 applies again.
echo "==> verifying the 0200 home country and its down migration on home_0200"
migrate_before home_0200 0200_organization_home_country
U200="user_01J0MA1LUSERA00000000000A2"
sql_in home_0200 <<SQL
INSERT INTO projects (id, organization_id, name, created_by, collection_name) VALUES
  ('a0000000-0000-4000-8000-000000000200', 'org_0200_projects', 'Only projects', '$U200', 'proj_0200_a'),
  ('a1000000-0000-4000-8000-000000000200', 'legacy_0200', 'Not a WorkOS id', '$U200', 'proj_0200_b');
INSERT INTO organizations (workos_organization_id) VALUES ('org_0200_settings');
SQL
apply_in home_0200 0200_organization_home_country.sql
check_in home_0200 "SELECT string_agg(workos_organization_id || '=' || home_country || '/' || time_zone, ',' ORDER BY workos_organization_id) FROM organizations WHERE workos_organization_id LIKE '%0200%'" "org_0200_projects=AT/Europe/Vienna,org_0200_settings=AT/Europe/Vienna" "0200 backfills a row for an organization that only made projects, and places every row"
refused_in home_0200 "UPDATE organizations SET home_country = 'at' WHERE workos_organization_id = 'org_0200_settings'" "organizations_home_country_iso" "a lower-case home country"
refused_in home_0200 "UPDATE organizations SET time_zone = 'Vienna' WHERE workos_organization_id = 'org_0200_settings'" "organizations_time_zone_shape" "a time zone that is no IANA name"
sql_in home_0200 <<<"UPDATE organizations SET time_zone = 'UTC' WHERE workos_organization_id = 'org_0200_settings';"
sql_in home_0200 <<<"INSERT INTO organizations (workos_organization_id) VALUES ('org_0200_dashboard');"
check_in home_0200 "SELECT coalesce(home_country, 'unplaced') FROM organizations WHERE workos_organization_id = 'org_0200_dashboard'" "unplaced" "0200: a row written later may still lack a country (the S15 gate refuses it)"
apply_in home_0200 0200_organization_home_country.down.sql
check_in home_0200 "SELECT count(*) FROM information_schema.columns WHERE table_name = 'organizations' AND column_name IN ('home_country', 'time_zone')" "0" "0200 down drops home_country and time_zone"
apply_in home_0200 0200_organization_home_country.sql
check_in home_0200 "SELECT count(*) FROM pg_constraint WHERE conname IN ('organizations_home_country_iso', 'organizations_time_zone_shape')" "2" "0200 applies again after its down"
echo "==> 0200 home country and its down migration verified"
