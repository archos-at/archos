import { z } from 'zod'
import { countryIdSchema, proposedRecordSchema } from './wire'

export const RELEASE_BUNDLE_FORMAT = 'knowledge-release/1'
/** With `agentApproved`: a build that knows only the first format refuses it instead of dropping the mark. */
export const AGENT_APPROVED_BUNDLE_FORMAT = 'knowledge-release/2'

export const MAX_BUNDLE_RECORDS = 5000

const sha256Schema = z.string().regex(/^[0-9a-f]{64}$/, 'a sha256 in lower-case hex')

export const releaseExportParamsSchema = z.object({
  countryId: countryIdSchema.describe('The country whose stable release is exported, e.g. "XA".'),
})

const bundleCaptureSchema = z.object({
  captureId: z.uuid().describe('Its id on the exporting deployment; the citations name it, and the import gives it a new one.'),
  basis: z.enum(['fetched', 'operator_supplied']).describe('How it was taken there.'),
  url: z.url().max(2000),
  finalUrl: z.string().max(2000).nullable(),
  contentType: z.string().max(200).nullable(),
  sha256: sha256Schema.describe('Of the bytes taken there.'),
  bytes: z.number().int().min(0),
  text: z.string().max(2_000_000).nullable().describe('The text every quote was checked against.'),
  retrievedAt: z.iso.datetime({ offset: true }),
})

const bundleTextSchema = z.object({
  manifestationKey: z.string().min(1).max(100),
  fileName: z.string().min(1).max(255).describe('The file the manifestation names: `<manifestationKey>-<12 hex of its sha256>.pdf`.'),
  sha256: sha256Schema.describe('Of the PDF; the bytes attached on the importing deployment must have it.'),
  url: z.string().max(2000).nullable().describe('Where it was fetched from; null for an upload.'),
  sourceId: z.string().max(200).nullable().describe('The source it was fetched through; null for an upload.'),
})

const comparedSourceSchema = z.object({
  sourceId: z.string().max(200),
  url: z.string().max(2000),
  sha256: sha256Schema,
  comparedAt: z.iso.datetime({ offset: true }),
})

const readBySchema = z.object({ model: z.string().max(200), readAt: z.iso.datetime({ offset: true }) })

export const releaseBundleSchema = z.object({
  format: z.enum([RELEASE_BUNDLE_FORMAT, AGENT_APPROVED_BUNDLE_FORMAT]),
  countryId: countryIdSchema,
  releaseSeq: z.number().int().min(0).describe('The newest stable release move of these records on the exporting deployment.'),
  records: z.array(proposedRecordSchema).min(1).max(MAX_BUNDLE_RECORDS),
  captures: z.array(bundleCaptureSchema).max(MAX_BUNDLE_RECORDS),
  texts: z.array(bundleTextSchema).max(MAX_BUNDLE_RECORDS),
  agentApproved: z
    .array(z.object({ recordId: z.string(), comparedWith: z.array(comparedSourceSchema).max(100), readBy: readBySchema.nullable() }))
    .max(MAX_BUNDLE_RECORDS)
    .optional()
    .describe('Records an agent approved on the exporting deployment on a handed-over confirmation, and the official pages each was compared with, and the model that read it a second time. Absent when a person approved them all.'),
  requires: z
    .array(z.object({ recordId: z.string(), countryId: z.string().nullable() }))
    .max(MAX_BUNDLE_RECORDS)
    .describe('Records of other countries these records name: released on the importing deployment first.'),
}).refine((bundle) => (bundle.format === AGENT_APPROVED_BUNDLE_FORMAT) === Boolean(bundle.agentApproved?.length), {
  path: ['format'],
  error: `a release with agentApproved, and only one, has the format ${AGENT_APPROVED_BUNDLE_FORMAT}`,
})
export type ReleaseBundle = z.infer<typeof releaseBundleSchema>
export type BundleText = z.infer<typeof bundleTextSchema>

export const releaseImportFields = {
  title: z.string().trim().min(1).max(200).optional().describe('The draft’s title; "Import of <country> release <seq>" when absent.'),
}
export const releaseImportFieldsSchema = z.object(releaseImportFields)
export type ReleaseImportBody = { bundle: ReleaseBundle; title?: string }

export interface ReleaseImportResult {
  changeRequestId: string
  status: 'created' | 'unchanged'
  requestStatus: string
  records: number
  captures: number
  texts: BundleText[]
}
