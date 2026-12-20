import { z } from 'zod'
import { pageQueryShape } from '@/lib/api/offset-page'
import type { BimModelHeader } from './model-queries'
import { type BimModelShelf, withShelf } from './model-shelf'
import type { BimModelSummary } from './types'

export const bimModelListQuerySchema = z.object({
  detail: z
    .enum(['summary', 'full'])
    .optional()
    .describe(
      '`summary` (the default): each model’s header with its storeys and totals. `full` adds the whole extracted summary: ' +
        'spatial tree, type counts, property set and material names, health (large; bim-model-get `view: one` reads it for one model).'
    ),
  ...pageQueryShape,
})

export type BimModelListQuery = z.infer<typeof bimModelListQuerySchema>

export interface BimModelDigest {
  schema: string | null
  projectName: string | null
  siteName: string | null
  buildingNames: string[]
  storeys: { name: string | null; elevation: number | null; elementCount: number }[]
  totals: BimModelSummary['totals']
  quantityTotals: BimModelSummary['quantityTotals']
  fileSizeBytes: number
}

function digestOf(summary: BimModelSummary): BimModelDigest {
  return {
    schema: summary.schema,
    projectName: summary.projectName,
    siteName: summary.siteName,
    buildingNames: summary.buildingNames,
    storeys: summary.storeys.map(({ name, elevation, elementCount }) => ({ name, elevation, elementCount })),
    totals: summary.totals,
    quantityTotals: summary.quantityTotals,
    fileSizeBytes: summary.fileSizeBytes,
  }
}

export type ListedBimModel = Omit<BimModelHeader, 'summary'> & {
  summary: BimModelSummary | BimModelDigest | null
  shelf: BimModelShelf
}

export function listedModels(models: readonly BimModelHeader[], detail: BimModelListQuery['detail']): ListedBimModel[] {
  return models.map((model) =>
    withShelf(detail === 'full' || !model.summary ? model : { ...model, summary: digestOf(model.summary) })
  )
}
