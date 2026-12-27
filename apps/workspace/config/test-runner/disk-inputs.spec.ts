// @vitest-environment node
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'

const UI_ROOT = path.resolve(__dirname, '..', '..')

const reading = (file: string, declaration?: string) => `${declaration ? `// @disk-inputs: ${declaration}\n` : ''}
import { readFileSync } from 'node:fs'

it('reads ${file}', () => {
  expect(readFileSync('${file}', 'utf8').length).toBeGreaterThan(0)
})
`

const SPECS = {
  'undeclared.spec.ts': reading('package.json'),
  'declared.spec.ts': reading('package.json', 'package.json'),
  'declared-elsewhere.spec.ts': reading('tsconfig.json', 'package.json'),
  'reading-nothing.spec.ts': `it('adds', () => expect(1 + 1).toBe(2))\n`,
  'globbing-elsewhere.spec.ts': `import { globSync } from 'node:fs'
it('globs outside the tree', () => expect(globSync('**/*.{spec,test}.ts', { cwd: '/proc/self/fdinfo' })).toEqual([]))
`,
  'loading-the-queue-sdk.spec.ts': `import { ConfigLoader } from '@hatchet-dev/typescript-sdk/util/config-loader'
it('finds no config file', () => expect(ConfigLoader.loadYamlConfig()).toBeUndefined())
`,
  'reading-a-bun-file.spec.ts': `it('reads through Bun.file', async () => expect(await Bun.file('package.json').text()).toContain('{'))\n`,
}

function runTheSpecs(): { output: string; spec: (name: string) => string } {
  const parent = path.join(UI_ROOT, '.cache')
  mkdirSync(parent, { recursive: true })
  const dir = mkdtempSync(path.join(parent, 'disk-inputs-'))
  try {
    for (const [name, source] of Object.entries(SPECS)) writeFileSync(path.join(dir, name), source)
    const env: NodeJS.ProcessEnv = { ...process.env, TZ: 'UTC', NODE_ENV: 'test' }
    for (const name of Object.keys(env)) if (name.startsWith('TEST_') || name === 'DISK_INPUTS') delete env[name]
    const specs = Object.keys(SPECS).map((name) => `./${path.relative(UI_ROOT, path.join(dir, name))}`)
    const run = spawnSync(process.execPath, ['test', '--isolate', '--timeout=50000', ...specs], {
      cwd: UI_ROOT,
      env,
      encoding: 'utf8',
      timeout: 60_000,
    })
    const spec = (name: string) => path.relative(UI_ROOT, path.join(dir, name))
    return { output: `${run.stdout}${run.stderr}`, spec }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('a spec file that reads the tree, run under this app’s bunfig', () => {
  let run: ReturnType<typeof runTheSpecs>

  beforeAll(() => {
    run = runTheSpecs()
  }, 90_000)

  it('fails when it declares no @disk-inputs line', () => {
    expect(run.output).toContain(`${run.spec('undeclared.spec.ts')} read 1 path(s) from the tree and declares no`)
  })

  it('fails when it reads outside the line it declares', () => {
    expect(run.output).toContain(`${run.spec('declared-elsewhere.spec.ts')} read 1 path(s) its @disk-inputs line`)
  })

  it('fails a read through Bun.file the same way', () => {
    expect(run.output).toContain(`${run.spec('reading-a-bun-file.spec.ts')} read 1 path(s) from the tree and declares no`)
  })

  it('passes when it reads what it declares, reads nothing, globs outside the tree, or loads the queue SDK', () => {
    for (const name of ['declared.spec.ts', 'reading-nothing.spec.ts', 'globbing-elsewhere.spec.ts', 'loading-the-queue-sdk.spec.ts']) {
      expect(run.output, run.output.slice(-4000)).not.toContain(`${run.spec(name)} read`)
    }
    expect(run.output).toMatch(new RegExp(`\\b${Object.keys(SPECS).length} pass\\b`))
  })
})
