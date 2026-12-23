import { DESIGN_PREVIEW_FORMATS } from '@/shared/design-systems/preview'
import { LANGUAGE, LANGUAGE_AXES } from '@/shared/document-design/compiler/language.mjs'
import { TYPEFACES } from '@/shared/typefaces'
import { z } from 'zod'
import { pageQueryShape } from '@/lib/api/offset-page'

export const PLATFORM_DEFAULT_ID = 'platform-default'

export const INLINE_TEXT_MAX_BYTES = 32 * 1024

export const designSystemResolveQuerySchema = z.object({
  projectId: z
    .string()
    .trim()
    .guid('A project id must be a UUID.')
    .optional()
    .describe('The project, from project-list; omit for the office’s own.'),
})
export type DesignSystemResolveQuery = z.infer<typeof designSystemResolveQuerySchema>

export const designSystemParamsSchema = z.object({
  id: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .describe(`From design-system-get \`view: resolved\`; the brand default is \`${PLATFORM_DEFAULT_ID}\`.`),
})

export const designSystemGetQuerySchema = z.object({
  path: z
    .string()
    .trim()
    .min(1)
    .max(256)
    .optional()
    .describe('A `files[].path`: answers that file’s bytes instead.'),
  documentId: z
    .guid()
    .optional()
    .describe('With `path`: that file as `view: import` finds it in this stored document, before a save takes it.'),
})
export type DesignSystemGetQuery = z.infer<typeof designSystemGetQuerySchema>

export const DESIGN_SYSTEM_FILE_MAX_BYTES = 16 * 1024 * 1024

export const DESIGN_SYSTEM_MAX_BYTES = 24 * 1024 * 1024

const README_MAX_CHARS = 64 * 1024

const storedId = (from: string) => z.string().trim().guid('A stored design system’s id is a UUID.').describe(from)

const designField = z
  .record(z.string(), z.unknown())
  .describe(
    `The whole design.json, as design-system-get answers \`design\`. Naming ${TYPEFACES.map(({ family }) => family).join(', ')} as a \`family\` in \`type.heading\` or \`type.body\` is enough: the files and the licence are added. \`language\` holds the design language, and a choice you leave out stays as it is: ${LANGUAGE_AXES.map((axis) => `\`${axis}\` (${LANGUAGE[axis].join(', ')})`).join(', ')}.`,
  )

const readmeField = z.string().max(README_MAX_CHARS).describe('The office’s design language in its own words, for what `design.language` has no choice for. These words win over the choices and over any style advice; empty is fine. Send `readme` as you read it with your change in it, never `rules`.')

const fromField = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .describe(`The system whose files (fonts, assets, templates) to start from; default \`${PLATFORM_DEFAULT_ID}\`.`)

export const designSystemWriteParamsSchema = z.object({ id: storedId('From design-system-get `view: list`.') })

export const designSystemFileParamsSchema = designSystemWriteParamsSchema.extend({
  path: z
    .string()
    .trim()
    .min(1)
    .max(256)
    .describe('`fonts/` (.ttf, .otf, a licence .txt), `assets/` (.svg) or `templates/` (.dotx, .potx, .xltx).'),
})

export const projectDesignSystemParamsSchema = z.object({
  id: z.string().trim().guid('A project id must be a UUID.').describe('The project, from project-list.'),
})

export const DESIGN_SYSTEM_IMPORT_MAX_FILES = 4

const DESIGN_SYSTEM_MAX_TAKEN = 24

const takenFileSchema = z
  .object({
    documentId: z.guid().describe('The stored document `view: import` read.'),
    path: z.string().trim().min(1).max(256).describe('A `files[].path` that import named for it.'),
  })
  .strict()
export type TakenFile = z.infer<typeof takenFileSchema>

const fromDocumentsField = z
  .array(takenFileSchema)
  .min(1)
  .max(DESIGN_SYSTEM_MAX_TAKEN)
  .refine(
    (taken) => new Set(taken.map((file) => file.documentId)).size <= DESIGN_SYSTEM_IMPORT_MAX_FILES,
    `Take files from at most ${DESIGN_SYSTEM_IMPORT_MAX_FILES} documents.`,
  )
  .refine((taken) => new Set(taken.map((file) => file.path)).size === taken.length, 'Two files go to the same path.')
  .describe('Logo, fonts and templates to take out of stored documents, without sending bytes; `design` names each `path` in its slot.')

const draftShape = {
  design: designField,
  readme: readmeField.optional(),
  from: fromField.optional(),
  fromDocuments: fromDocumentsField.optional(),
}

export const designSystemCheckSchema = z.object(draftShape)
export type DesignSystemCheckInput = z.infer<typeof designSystemCheckSchema>

export const designSystemCreateSchema = z.object({
  name: z.string().trim().min(1).max(120).optional().describe('Sets design.json `name`.'),
  projectId: z.string().trim().guid().optional().describe('For one project (from project-list); omit for the office’s.'),
  from: fromField.optional(),
  design: designField.optional().describe('design.json; omit to take the `from` system’s.'),
  readme: readmeField.optional(),
  fromDocuments: fromDocumentsField.optional(),
})
export type DesignSystemCreateInput = z.infer<typeof designSystemCreateSchema>

export const designSystemUpdateSchema = z
  .object({
    design: designField.optional(),
    readme: readmeField.optional(),
    fromDocuments: fromDocumentsField.optional(),
    revision: z.string().trim().min(1).max(128).optional().describe('The `revision` you read before your change: a 409 instead of overwriting what somebody saved since.'),
  })
  .refine(
    (input) => input.design !== undefined || input.readme !== undefined || input.fromDocuments !== undefined,
    'Send `design`, `readme`, `fromDocuments` or several of them.',
  )
export type DesignSystemUpdateInput = z.infer<typeof designSystemUpdateSchema>

export const projectDesignSystemSetSchema = z.object({
  designSystemId: z
    .string()
    .trim()
    .min(1)
    .max(64)
    .nullable()
    .describe('A system from design-system-get `view: list`, copied as the project’s own; null: the office’s.'),
})
export type ProjectDesignSystemSetInput = z.infer<typeof projectDesignSystemSetSchema>

export const designSystemListQuerySchema = z.object({ ...pageQueryShape })
export type DesignSystemListQuery = z.infer<typeof designSystemListQuerySchema>

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/

const sentFileSchema = z
  .object({
    name: z.string().trim().min(1).max(255).describe('With its extension: .docx, .dotx, .pptx, .potx, .xlsx, .xltx or .pdf.'),
    contentBase64: z
      .string()
      .min(1)
      .max(Math.ceil(DESIGN_SYSTEM_MAX_BYTES / 3) * 4)
      .regex(BASE64, 'contentBase64 must be standard base64'),
  })
  .strict()
export type DesignSystemSentFile = z.infer<typeof sentFileSchema>

const storedFileSchema = z.object({ documentId: z.guid().describe('From document-list.') }).strict()

export const designSystemImportSchema = z.object({
  files: z
    .array(z.union([sentFileSchema, storedFileSchema]))
    .min(1)
    .max(DESIGN_SYSTEM_IMPORT_MAX_FILES),
})
export type DesignSystemImportInput = z.infer<typeof designSystemImportSchema>

export const designSystemPreviewSchema = z.object({
  format: z.enum(DESIGN_PREVIEW_FORMATS).describe('The sample to make: `pdf`, `docx`, `xlsx` or `pptx`.'),
})
export type DesignSystemPreviewInput = z.infer<typeof designSystemPreviewSchema>

export const designSystemDraftPreviewSchema = z.object({ ...designSystemPreviewSchema.shape, ...draftShape })
export type DesignSystemDraftPreviewInput = z.infer<typeof designSystemDraftPreviewSchema>
