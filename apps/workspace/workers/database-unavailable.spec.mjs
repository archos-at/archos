// @disk-inputs: app/**, bff/**, i18n/**, observability/**, purger/**, server.js, shared/**, types/**, ui/**, utils/**, workers/**
/**
 * @vitest-environment node
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  TransactionFailed,
  UNAVAILABLE_DRIVER_CODES,
  UNAVAILABLE_ERRNOS,
  databaseUnavailableCode,
  namingTransactionFailures,
} from './database-unavailable.js'
import { databaseUnavailableCode as appDatabaseUnavailableCode } from '../bff/db/errors'
import { classifyConsoleRecord } from '../observability/otel-logs.js'
import { calleeName, callsTo, parseSource, ts, walk, sourcesNaming } from '../tests/test-utils/source-ast'
import { srcEntries, srcPath } from '../tests/test-utils/source-tree'

const UI_ROOT = path.resolve(__dirname, '..')

/** One code from every family: class 08, the shutdown SQLSTATEs, errnos, driver codes. */
const EVERY_CODE = ['08000', '08006', '08P01', '57P01', '57P02', '57P03', ...UNAVAILABLE_ERRNOS, ...UNAVAILABLE_DRIVER_CODES]

/** Codes that mean a query was wrong, not that the database was gone. */
const NOT_AN_OUTAGE = ['23505', '23503', '22P02', '42P01', '40001', '57014', 'P0001', 'ERR_INVALID_ARG_TYPE']

describe('databaseUnavailableCode', () => {
  it('knows every code family', () => {
    const failedWith = (code) => new TransactionFailed(false, Object.assign(new Error(code), { code }))
    for (const code of EVERY_CODE) expect(databaseUnavailableCode(failedWith(code)), code).toBe(code)
    for (const code of NOT_AN_OUTAGE) expect(databaseUnavailableCode(failedWith(code)), code).toBeUndefined()
  })

  it('finds the code where Drizzle hangs it, on the cause', () => {
    const socket = Object.assign(new Error('connect EHOSTUNREACH 10.111.223.83:5432'), { code: 'EHOSTUNREACH' })
    const drizzle = new Error('Failed query: select 1', { cause: socket })
    expect(databaseUnavailableCode(drizzle)).toBe('EHOSTUNREACH')
  })

  it('finds it on a worker’s bare postgres.js error', () => {
    const shutdown = Object.assign(new Error('the database system is starting up'), { code: '57P03' })
    expect(databaseUnavailableCode(shutdown)).toBe('57P03')
  })

  it('finds a socket errno on the error postgres.js rejects a query with, which it marks with the query', () => {
    const refused = Object.defineProperties(Object.assign(new Error('connect ECONNREFUSED 10.0.0.7:5432'), { code: 'ECONNREFUSED' }), {
      query: { value: 'select 1' },
      parameters: { value: [] },
    })
    expect(databaseUnavailableCode(refused)).toBe('ECONNREFUSED')
  })

  it('finds a socket errno under a transaction that failed before its body ran', () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED 10.0.0.7:5432'), { code: 'ECONNREFUSED' })
    expect(databaseUnavailableCode(new TransactionFailed(false, refused))).toBe('ECONNREFUSED')
  })

  it.each(UNAVAILABLE_ERRNOS)('is undefined for a fetch that failed with %s, which is no database', (code) => {
    const fetchFailed = new TypeError('fetch failed', { cause: Object.assign(new Error(`getaddrinfo ${code} files`), { code }) })
    expect(databaseUnavailableCode(fetchFailed)).toBeUndefined()
    expect(databaseUnavailableCode(Object.assign(new Error(`connect ${code}`), { code }))).toBeUndefined()
  })

  it('is undefined for a fetch failure thrown inside a transaction body, which began', async () => {
    const fetchFailed = new TypeError('fetch failed', { cause: Object.assign(new Error('connect ECONNREFUSED 10.0.0.9:8700'), { code: 'ECONNREFUSED' }) })
    const sql = namingTransactionFailures({ begin: async (body) => body({}) })

    const thrown = await sql.begin(async () => { throw fetchFailed }).catch((error) => error)

    expect(thrown).toBe(fetchFailed)
    expect(databaseUnavailableCode(thrown)).toBeUndefined()
  })

  it('names a transaction that failed before its body ran, and passes the mode on', async () => {
    const refused = Object.assign(new Error('connect ECONNREFUSED 10.0.0.7:5432'), { code: 'ECONNREFUSED' })
    const begin = vi.fn(async () => { throw refused })
    const sql = namingTransactionFailures({ begin })

    const thrown = await sql.begin('read only', async () => undefined).catch((error) => error)

    expect(begin).toHaveBeenCalledWith('read only', expect.any(Function))
    expect(thrown).toBeInstanceOf(TransactionFailed)
    expect(thrown.cause).toBe(refused)
    expect(databaseUnavailableCode(thrown)).toBe('ECONNREFUSED')
  })

  it('names a connection that dropped after the body ran, before its COMMIT, which postgres.js throws bare', async () => {
    const reset = Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' })
    const sql = namingTransactionFailures({
      begin: async (body) => {
        await body({})
        throw reset
      },
    })

    const thrown = await sql.begin(async () => 'written').catch((error) => error)

    expect(thrown).toBeInstanceOf(TransactionFailed)
    expect(thrown.message).toBe('A transaction failed outside its body: read ECONNRESET')
    expect(thrown.cause).toBe(reset)
    expect(databaseUnavailableCode(thrown)).toBe('ECONNRESET')
  })

  it('passes a database error the driver rethrows at the end through unchanged, so its SQLSTATE stays on top', async () => {
    const duplicate = Object.assign(new Error('duplicate key value violates unique constraint'), { name: 'PostgresError', code: '23505' })
    const sql = namingTransactionFailures({
      begin: async (body) => {
        await body({})
        throw duplicate
      },
    })

    const thrown = await sql.begin(async () => undefined).catch((error) => error)

    expect(thrown).toBe(duplicate)
    expect(databaseUnavailableCode(thrown)).toBeUndefined()
  })

  it('settles a body that answers an array of queries the way postgres.js does, all of them', async () => {
    const sql = namingTransactionFailures({ begin: async (body) => body({}) })

    await expect(sql.begin(() => [Promise.resolve(1), Promise.resolve(2)])).resolves.toEqual([1, 2])
  })

  it('is undefined for a bad query and for anything that is not an error', () => {
    const dup = new Error('Failed query', { cause: Object.assign(new Error('duplicate'), { code: '23505' }) })
    expect(databaseUnavailableCode(dup)).toBeUndefined()
    expect(databaseUnavailableCode(null)).toBeUndefined()
    expect(databaseUnavailableCode('ECONNREFUSED')).toBeUndefined()
  })

  it('is the very function the app imports from @/lib/db/errors', () => {
    expect(appDatabaseUnavailableCode).toBe(databaseUnavailableCode)
  })
})

describe('the log bridge reads the same code set', () => {
  /** Next's `⨯` record for a page render whose query met an unreachable database. */
  const renderFailure = (code) =>
    [
      '⨯ Error: Failed query: select "id" from "projects" where "projects"."id" = $1',
      'params: 38d1bb85-5d06-40a5-b88d-1b74043b11a4',
      `  [cause]: Error: the database said ${code}`,
      `    code: '${code}',`,
    ].join('\n')

  it.each(EVERY_CODE)('reclassifies a render that failed with %s to WARN', (code) => {
    expect(classifyConsoleRecord('error', renderFailure(code))).toEqual({
      severityNumber: 13,
      severityText: 'WARN',
      attributes: { 'grid.severity.reclassified': 'database-unavailable-render' },
    })
  })

  it.each(NOT_AN_OUTAGE)('keeps a render that failed with %s at ERROR', (code) => {
    expect(classifyConsoleRecord('error', renderFailure(code)).severityNumber).toBe(17)
  })
})

const SCRIPT_EXTENSIONS = new Set(['js', 'cjs', 'mjs', 'ts', 'tsx'])

const isScript = (file) => SCRIPT_EXTENSIONS.has(path.extname(file).slice(1)) && !/\.(spec|test)\./.test(file)

function filesUnder(entry) {
  const full = path.join(UI_ROOT, entry)
  if (statSync(full).isFile()) return [entry]
  return readdirSync(full).flatMap((name) => (name === 'node_modules' ? [] : filesUnder(path.join(entry, name))))
}

describe('every postgres client we run', () => {
  it('is wrapped in namingTransactionFailures, so a transaction the driver failed outside its body reads as the database', () => {
    const served = [...sourcesNaming(['postgres'], UI_ROOT), ...['purger', 'workers'].flatMap(filesUnder).filter(isScript)]
    const bare = served.filter((file) =>
      callsTo(parseSource(file, UI_ROOT), 'postgres').some((call) => !(ts.isCallExpression(call.parent) && calleeName(call.parent) === 'namingTransactionFailures')),
    )
    expect(bare).toEqual([])
  })
})

describe('the code set is spelled once', () => {
  const SPELLED = /CONNECTION_DESTROYED|^57P0\d$|57P0\[|08\[0-9A-Z\]/
  const SCANNED_DIRS = ['purger', 'workers', 'observability']
  const HOME = path.join('workers', 'database-unavailable')

  function spellings(source) {
    const found = []
    walk(source, (node) => {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node) || ts.isIdentifier(node) || ts.isRegularExpressionLiteral(node)) {
        found.push(node.text)
      }
    })
    return found
  }

  it('appears in no other source file', () => {
    const extra = [...readdirSync(UI_ROOT).filter((name) => name.startsWith('server.')), ...SCANNED_DIRS].flatMap(filesUnder)
    const copies = [...srcEntries(UI_ROOT), ...extra]
      .filter(isScript)
      .filter((file) => file.slice(0, -path.extname(file).length) !== HOME)
      .filter((file) => ['CONNECTION_DESTROYED', '57P0', '08['].some((code) => readFileSync(srcPath(file, UI_ROOT), 'utf8').includes(code)))
      .filter((file) => spellings(parseSource(srcPath(file, UI_ROOT), UI_ROOT)).some((text) => SPELLED.test(text)))
    expect(copies).toEqual([])
  })
})
