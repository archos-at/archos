import { spellingKey } from '../folders/names.ts'
import names from './private-names.json' with { type: 'json' }

const onlyWords = (name: string): string => spellingKey(name).replace(/[^\p{L}]+/gu, ' ').trim()
const known = new Set([...names.de, ...names.en].map(onlyWords))

/** Whether a folder's own name says that it is about fees, wages, staff or the office itself. */
export const soundsPrivate = (name: string): boolean => known.has(onlyWords(name))
