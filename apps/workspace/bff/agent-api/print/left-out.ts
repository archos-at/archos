import { isRecord } from '../json-record'
import { type DoorCall, callText } from './call'
import { type Row, isEmpty } from './cell'
import { type Column, isHiddenInLists } from './table'

export interface Elsewhere {
  readonly keys: readonly string[]
  readonly call: DoorCall
}

export interface Printed {
  readonly rows: readonly Row[]
  readonly columns: readonly Column[]
  readonly aside?: readonly string[]
  readonly record?: boolean
  readonly elsewhere?: readonly Elsewhere[]
}

const NOT_SHOWN_CHARS = 240

const isItsLink = (key: string, row: Row): boolean => key === 'url' || (key === 'href' && !isEmpty(row.url))

function unshown(row: Row, shown: readonly string[], path = ''): string[] {
  return Object.entries(row).flatMap(([key, value]) => {
    const at = `${path}${key}`
    if (isEmpty(value) || shown.includes(at) || (path === '' && isItsLink(key, row))) return []
    const partly = isRecord(value) && shown.some((each) => each.startsWith(`${at}.`))
    return partly ? unshown(value, shown, `${at}.`) : [at]
  })
}

function clipped(names: readonly string[]): string {
  let said = names[0] as string
  for (const [at, name] of names.slice(1).entries()) {
    if (said.length + name.length > NOT_SHOWN_CHARS) return `${said} and ${names.length - at - 1} more fields`
    said += `, ${name}`
  }
  return said
}

export function leftOut({ rows, columns, aside = [], record = false, elsewhere = [] }: Printed): string[] {
  const shown = columns.flatMap(({ keys }) => keys)
  const names = [...new Set([...rows.flatMap((row) => unshown(row, shown).filter((name) => record || !isHiddenInLists(name, row))), ...aside])]
  const found = elsewhere.flatMap(({ keys, call }) => {
    const there = names.filter((name) => keys.includes(name))
    return there.length > 0 ? [{ there, call }] : []
  })
  const rest = names.filter((name) => !found.some(({ there }) => there.includes(name)))
  return [
    ...found.map(({ there, call }) => `Not shown: ${there.join(', ')}. They are in: ${callText(call)}`),
    ...(rest.length > 0 ? [`Not shown: ${record ? rest.join(', ') : clipped(rest)}.`] : []),
  ]
}
