import { z } from 'zod'

export const SYMBOL_KIND_ROLES = ['counted', 'mark', 'asked'] as const
export type SymbolKindRole = (typeof SYMBOL_KIND_ROLES)[number]

export const MAX_SYMBOL_KINDS = 80
export const MAX_SYMBOL_GROUPS = 600
export const MAX_GROUP_SHARES = 80

const share = z.number().finite().min(0).max(1)

export const symbolKindSchema = z
  .object({
    name: z.string().min(1).max(60).describe('The kind as the sheet names it, e.g. its legend entry.'),
    looks: z.string().max(200).describe('What a symbol of this kind looks like on the sheet.'),
    role: z
      .enum(SYMBOL_KIND_ROLES)
      .describe("'counted': a thing to count; 'mark': a mark never counted; 'asked': the kind the question names."),
  })
  .strict()
export type SymbolKind = z.infer<typeof symbolKindSchema>

export const symbolGroupSchema = z
  .object({
    fingerprint: z.string().min(1).max(64).describe("The fingerprint of the group's symbol drawing."),
    nothing: share.describe('The share the decision model gave none of the kinds.'),
    shares: z
      .record(z.string(), share)
      .refine((shares) => Object.keys(shares).length <= MAX_GROUP_SHARES, `At most ${MAX_GROUP_SHARES} shares a group.`)
      .describe("The group's share of each kind, by the kind's name; a kind left out has none."),
  })
  .strict()
export type SymbolGroup = z.infer<typeof symbolGroupSchema>

export const symbolSortingSchema = z
  .object({
    kinds: z.array(symbolKindSchema).max(MAX_SYMBOL_KINDS),
    groups: z.array(symbolGroupSchema).max(MAX_SYMBOL_GROUPS),
  })
  .strict()
export type SymbolSorting = z.infer<typeof symbolSortingSchema>

export const storeSymbolSortingRequestSchema = z
  .object({
    documentId: z.string().uuid(),
    versionId: z.string().uuid(),
    page: z.number().int().min(1).max(100_000),
    kinds: symbolSortingSchema.shape.kinds,
    groups: symbolSortingSchema.shape.groups,
  })
  .strict()
  .superRefine((input, context) => {
    const names = new Set<string>()
    input.kinds.forEach((kind, index) => {
      const folded = kind.name.toLowerCase()
      if (names.has(folded)) {
        context.addIssue({ code: 'custom', message: `The kind ${kind.name} is named twice.`, path: ['kinds', index, 'name'] })
      }
      names.add(folded)
    })
    const named = new Set(input.kinds.map((kind) => kind.name))
    const fingerprints = new Set<string>()
    input.groups.forEach((group, index) => {
      if (fingerprints.has(group.fingerprint)) {
        context.addIssue({ code: 'custom', message: 'The fingerprint is given twice.', path: ['groups', index, 'fingerprint'] })
      }
      fingerprints.add(group.fingerprint)
      for (const key of Object.keys(group.shares)) {
        if (!named.has(key)) {
          context.addIssue({ code: 'custom', message: `The share names ${key}, which is not a kind.`, path: ['groups', index, 'shares', key] })
        }
      }
    })
  })
export type StoreSymbolSortingRequest = z.infer<typeof storeSymbolSortingRequestSchema>

export interface StoreSymbolSortingResponse {
  stored: true
  kinds: number
  groups: number
}
