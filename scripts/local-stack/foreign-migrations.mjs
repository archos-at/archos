import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'

const directory = process.argv[2]
const applied = readFileSync(0, 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((line) => line.split(' '))

const { entries } = JSON.parse(readFileSync(path.join(directory, 'meta/_journal.json'), 'utf8'))
const own = new Map(
  entries.map(({ when, tag }) => {
    const sql = readFileSync(path.join(directory, `${tag}.sql`))
    return [String(when), { tag, hash: createHash('sha256').update(sql).digest('hex') }]
  })
)
const newest = Math.max(0, ...applied.map(([when]) => Number(when)))
const held = new Set(applied.map(([when]) => when))

const foreign = applied.flatMap(([when, hash]) => {
  const mine = own.get(when)
  if (!mine) return [`one of ${new Date(Number(when)).toISOString()} that this checkout does not have`]
  return mine.hash === hash ? [] : [`${mine.tag} was applied with other contents`]
})
const skipped = entries.filter(({ when }) => when < newest && !held.has(String(when))).map(({ tag }) => `${tag} would never be applied`)

console.log([...foreign, ...skipped].slice(0, 3).join('; '))
