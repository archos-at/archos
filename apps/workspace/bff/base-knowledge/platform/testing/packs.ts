import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { proposedRecordSchema, type ProposedRecord } from '../wire'

export interface KnowledgePack {
  countryId: string
  title: string
  records: Record<string, unknown>[]
}

export const readPack = (name: string): KnowledgePack =>
  JSON.parse(readFileSync(join(process.cwd(), '..', '..', 'configs', 'knowledge-packs', name), 'utf8'))

export const packRecords = (name: string): ProposedRecord[] => proposedRecordSchema.array().parse(readPack(name).records)
