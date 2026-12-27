import { z } from 'zod'

export const binDocumentRequestSchema = z.object({ ifMatch: z.string().min(1).optional() }).strict()

export const documentBinResultSchema = z.object({
  documentId: z.string(),
  binEntryId: z.string(),
  purgeAfter: z.string(),
  subpages: z.number().int().nonnegative().default(0),
  stayed: z.array(z.object({ id: z.string(), title: z.string() })).default([]),
})
export type DocumentBinResult = z.infer<typeof documentBinResultSchema>
