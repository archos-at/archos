import { char, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core'

export const organizations = pgTable('organizations', {
  workosOrganizationId: text('workos_organization_id').primaryKey(),
  displayName: text('display_name'),
  defaultLocale: text('default_locale'),
  homeCountry: char('home_country', { length: 2 }),
  timeZone: text('time_zone'),
  residencyCell: text('residency_cell'),
  settings: jsonb('settings').notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export type Organization = typeof organizations.$inferSelect

export const PLATFORM_OWNED_SETTINGS = ['storageQuotaBytes', 'maxUploadFileBytes', 'ingestMonthlyAllowance'] as const

export const DEDICATED_ROUTE_SETTINGS = {
  zdrOnly:
    'zero data retention is switched through PUT /api/organization/model-config/zdr, which requires org:models:manage',
  uploadScreening:
    'upload screening is changed through PUT /api/organization/upload-screening, which validates the policy',
  downloadLogRetentionDays:
    'the download log retention is changed through PUT /api/organization/download-log/retention, which bounds it to 30-365 days and audits it',
  webSearchEnabled:
    'web search is switched through PUT /api/organization/web-search, which takes a boolean and audits it',
  confidentialReleaseForbidden:
    'whether the office forbids releasing a draft drawn from restricted folders or other projects is switched through PUT /api/organization/confidential-release, which takes a boolean and audits it',
  memberConnectorsForbidden:
    'whether the office forbids members to add their own connectors is switched through PUT /api/organization/connectors, which takes a boolean and audits it',
  deletedFolderContent:
    'what happens to content derived from deleted folders is changed through PUT /api/organization/deleted-folder-content, which validates the choice',
  llmProviderMode:
    'whose account the model calls run on is switched through PUT /api/organization/llm-credentials/mode, which requires org:models:manage and audits it',
  modelSharing:
    'whether linked CAD models share their state with their project is switched through PUT /api/organization/model-sharing, which takes a boolean and audits it',
  modelSharingChoice:
    'who switched the sharing of CAD models and when is written by PUT /api/organization/model-sharing with the switch itself',
  cadUpdates:
    'when the computers of the office take a new version of the CAD connector is changed through PUT /api/organization/cad-updates, which validates the choice and audits it',
  cadReports:
    'what the computers of the office report on how the CAD connector is used is changed through PUT /api/organization/cad-reports, which validates the level and audits it',
} as const
