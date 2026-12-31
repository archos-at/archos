import { z } from 'zod'

export const cadMeasuredFromSchema = z.object({
  point: z.enum(['projectZero', 'seaLevel', 'story', 'wallBase', 'wallTop']),
  story: z.number().int().optional(),
  storyName: z.string().max(300).optional(),
})
export type CadMeasuredFrom = z.infer<typeof cadMeasuredFromSchema>

export interface CadPropertyColumn {
  key: string
  type: string
  unit: string | null
  editable: boolean
}

export interface CadElementRow {
  guid: string
  type: string
  elementId: string | null
  story: number | null
  values: Record<string, unknown>
  measuredFrom?: Record<string, CadMeasuredFrom>
}

export interface CadOverview {
  projectName: string
  stories: { index: number; name: string; elevation: number }[]
  elementCounts: Record<string, number>
  selection: { count: number; rows: CadElementRow[] }
}

export interface CadElements {
  rows: CadElementRow[]
  total: number
  columns: CadPropertyColumn[]
  unknownColumns: string[]
  notFound?: string[]
  missedWithoutValue?: string[]
}
