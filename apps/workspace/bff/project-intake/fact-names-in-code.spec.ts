// @disk-inputs: app/**, bff/**, purger/**, shared/**, ui/**, utils/**, workers/**
// @vitest-environment node
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import ts from 'typescript-api'
import { describe, expect, it } from 'vitest'
import { FINGERPRINT_KEYS } from '@/lib/cross-project/fingerprint'
import { projectIntakeDefinitionV1 } from '@/lib/project-profile/intake-definition'
import { LEGACY_PROFILE_KEYS } from '@/lib/project-profile/legacy-names'
import { SITE_PROFILE_KEYS } from '@/lib/site-resolution/profile'
import { PROJECT_KEYS } from '@/lib/text/answer-directives'
import { profileFactNames, type ProfileFactName } from './fact-names'

const ROOTS = ['app', 'bff', 'ui', 'shared', 'utils', 'workers', 'purger']
const SOURCE = /\.(tsx?|m?js)$/
const SPEC = /\.(spec|test|fixtures)\.[a-z]+$/

const THE_INTAKE: Record<string, string> = {
  'bff/project-profile/intake-stages/': 'The definition itself: every name it writes is a name the intake defines.',
  'bff/project-profile/intake-legacy-answers.ts': 'Reads the names an old stored profile holds, to carry them over into the answers of today.',
  'bff/project-profile/legacy-names.ts': 'The table of old names, normalized to the names of today before anything reads a stored profile.',
}

const NOT_THE_INTAKE: Record<string, string> = {
  'bff/cross-project/service.ts#oib_edition':
    'The closing debrief suggests the edition of the technical guidelines a project was planned under, and the person confirms it; cross-project, the references and the debrief read it. The intake does not ask for it.',
  'ui/features/projects/components/closing-debrief.tsx#oib_edition': 'The same fact, shown in the closing debrief.',
  'ui/features/project-intake/lib/display.ts#oib_edition': 'The same fact, shown where the person confirms it.',
  'app/dev/_fixtures/project-intake.ts#oib_edition': 'The same fact, in the preview of the step where the person confirms it.',
  'bff/bim/query-schema.ts#main_use':
    "The model rules' mainUse parameter keeps the tokens of the retired main_use fact and normalizes a German token with its table; it reads no profile.",
  'bff/documents/dossier.ts#escape_level': "A document's fact, which profile-contradictions compares with escape_level_m.",
  'bff/documents/profile-contradictions.ts#escape_level': "A document's fact, compared with escape_level_m.",
  'bff/files-contract/types.generated.ts#escape_level': 'A fact the file service reads off a document, generated from its contract.',
  'bff/files-contract/zod.generated.ts#escape_level': 'A fact the file service reads off a document, generated from its contract.',
  'shared/cards/generated.ts#escape_level': 'A marker a section drawing card draws, generated from the card contract.',
  'shared/cards/legacy.ts#escape_level': 'A marker a section drawing card draws, under its old German name.',
  'ui/features/cards/preview-fixtures.ts#escape_level': 'A marker a section drawing card draws.',
  'app/dev/cards/schematic-cards-sections.tsx#escape_level': 'A marker a section drawing card draws.',
  'app/dev/chat-turn/answer-fixtures.ts#escape_level': 'A marker a section drawing card draws.',
}

const NAMES = profileFactNames(projectIntakeDefinitionV1)
const DEFINED = new Map<string, ProfileFactName>(NAMES.facts.map((fact) => [fact.name, fact]))
const REGISTER = new Set<string>(SITE_PROFILE_KEYS.filter((key) => !DEFINED.has(key)))
const RETIRED = new Set(Object.values(LEGACY_PROFILE_KEYS).filter((name) => !DEFINED.has(name) && !REGISTER.has(name)))
const BUILDING = new RegExp(`^${NAMES.buildingPrefix}[1-9]\\d*$`)

function reads(fact: ProfileFactName, scopes: readonly string[]): boolean {
  if (fact.scope === 'project') return scopes.length === 0
  if (fact.scope === 'procedure') return scopes.length === 1 && NAMES.procedures.includes(scopes[0])
  if (fact.scope === 'building') return scopes.length === 1 && BUILDING.test(scopes[0])
  return scopes.length === 2 && BUILDING.test(scopes[0]) && (fact.uses ?? []).includes(scopes[1])
}

function refusal(key: string, whole: boolean): string | null {
  const [name, ...scopes] = key.split('@')
  if (REGISTER.has(name)) return scopes.length === 0 ? null : `the address register writes ${name} without a scope`
  const fact = DEFINED.get(name)
  if (!fact) return `${name} is no fact the intake defines`
  if (!whole) return fact.scope === 'project' && key.includes('@') ? `the intake reads ${name} without a scope` : null
  return reads(fact, scopes) ? null : `the intake reads ${name} as ${fact.key}, not ${key}`
}

function sourceFiles(dir: string, found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') sourceFiles(full, found)
    } else if (SOURCE.test(entry.name) && !SPEC.test(entry.name)) {
      found.push(full)
    }
  }
  return found
}

interface Named {
  where: string
  key: string
  whole: boolean
}

const literalOf = (node: ts.Node): { text: string; whole: boolean } | null => {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return { text: node.text, whole: true }
  if (ts.isTemplateExpression(node)) return { text: node.head.text, whole: false }
  return null
}

const SECTIONS = new Set(['facts', 'assumptions'])
const unwrapped = (node: ts.Expression): ts.Expression => {
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) return unwrapped(node.expression)
  if (ts.isBinaryExpression(node) && ['??', '||'].includes(node.operatorToken.getText())) return unwrapped(node.left)
  return node
}
const PROFILE = /profile$/i
const nameOf = (node: ts.Expression): string | null =>
  ts.isIdentifier(node) ? node.text : ts.isPropertyAccessExpression(node) ? node.name.text : null
const readsProfile = (node: ts.Expression): boolean => {
  const inner = unwrapped(node)
  return ts.isPropertyAccessExpression(inner) && SECTIONS.has(inner.name.text) && PROFILE.test(nameOf(inner.expression) ?? '')
}

function declarationOf(name: ts.Identifier): ts.Node | null {
  for (let scope: ts.Node | undefined = name.parent; scope; scope = scope.parent) {
    if (ts.isFunctionLike(scope)) {
      const parameter = scope.parameters.find((entry) => ts.isIdentifier(entry.name) && entry.name.text === name.text)
      if (parameter) return parameter
    }
    if (ts.isBlock(scope) || ts.isSourceFile(scope) || ts.isCaseClause(scope) || ts.isModuleBlock(scope)) {
      for (const statement of scope.statements) {
        if (!ts.isVariableStatement(statement)) continue
        const declared = statement.declarationList.declarations.find((entry) => ts.isIdentifier(entry.name) && entry.name.text === name.text)
        if (declared) return declared
      }
    }
  }
  return null
}

const isProfileSection = (node: ts.Expression): boolean => {
  const inner = unwrapped(node)
  if (!ts.isIdentifier(inner)) return readsProfile(inner)
  const declared = declarationOf(inner)
  return !!declared && ts.isVariableDeclaration(declared) && !!declared.initializer && readsProfile(declared.initializer)
}

function namedIn(path: string): Named[] {
  const text = readFileSync(path, 'utf8')
  const tree = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const file = relative(process.cwd(), path)
  const found: Named[] = []
  const at = (node: ts.Node) => `${file}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1}`
  const walk = (node: ts.Node) => {
    const literal = literalOf(node)
    const pointer = literal && /^\/(facts|assumptions)\/(.+)$/.exec(literal.text)
    if (literal && pointer) {
      const key = pointer[2].split('/')[0]
      if (key) found.push({ where: at(node), key, whole: literal.whole || pointer[2].includes('/') })
    } else if (literal) {
      const name = literal.text.split('@')[0]
      if (RETIRED.has(name)) found.push({ where: at(node), key: literal.text, whole: literal.whole })
    }
    if (ts.isPropertyAccessExpression(node) && isProfileSection(node.expression)) {
      found.push({ where: at(node), key: node.name.text, whole: true })
    }
    if (ts.isElementAccessExpression(node) && isProfileSection(node.expression)) {
      const key = literalOf(node.argumentExpression)
      if (key?.text) found.push({ where: at(node), key: key.text, whole: key.whole })
    }
    ts.forEachChild(node, walk)
  }
  walk(tree)
  return found
}

const intakeOwns = (file: string) => Object.keys(THE_INTAKE).some((path) => file.startsWith(path))
const named = ROOTS.flatMap((root) => sourceFiles(join(process.cwd(), root)))
  .filter((path) => !intakeOwns(relative(process.cwd(), path)))
  .flatMap(namedIn)
const known = ({ where, key }: Named) => `${where.split(':')[0]}#${key.split('@')[0]}`

describe('workspace code outside the intake', () => {
  it('names a profile fact only as the intake defines it, or as the address register writes it', () => {
    const stray = named.filter((entry) => !Object.hasOwn(NOT_THE_INTAKE, known(entry)))
    const refused = stray.flatMap((entry) => {
      const why = refusal(entry.key, entry.whole)
      return why ? [`${entry.where} ${entry.key}: ${why}`] : []
    })
    expect(refused).toEqual([])
  })

  it('names no retired name the intake no longer writes, but where it means something else', () => {
    const retired = named.filter((entry) => RETIRED.has(entry.key.split('@')[0]))
    expect(retired.filter((entry) => !Object.hasOwn(NOT_THE_INTAKE, known(entry))).map((entry) => `${entry.where} ${entry.key}`)).toEqual([])
  })

  it('keeps each exception still needed, each with its reason', () => {
    const seen = new Set(named.map(known))
    expect(Object.keys(NOT_THE_INTAKE).filter((entry) => !seen.has(entry))).toEqual([])
  })

  it('reads the fingerprint and the answer directives under names the intake defines', () => {
    for (const name of [...FINGERPRINT_KEYS, ...Object.values(PROJECT_KEYS)]) expect(DEFINED.has(name), name).toBe(true)
  })

  it('finds the names it is meant to find (positive control)', () => {
    const where = (fragment: string) => named.filter((entry) => entry.where.startsWith(fragment)).map((entry) => entry.key)
    expect(where('bff/project-intake/view.ts')).toEqual(expect.arrayContaining(['municipality', 'federal_state', 'site_address']))
    expect(where('bff/agent-api/catalog/projects.ts')).toContain('escape_level_m@bldg1')
    expect(where('bff/base-knowledge/office/service.ts')).toEqual(expect.arrayContaining(['federal_state', 'country']))
    expect(refusal('main_use', true)).toMatch(/no fact the intake defines/)
    expect(refusal('heat_supply', true)).toMatch(/heat_supply@bldg1/)
    expect(refusal('dwelling_units@bldg1@office', true)).not.toBeNull()
    expect(refusal('procedure_type@p1', true)).not.toBeNull()
  })
})
