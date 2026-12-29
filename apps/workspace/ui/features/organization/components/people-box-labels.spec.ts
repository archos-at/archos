// @disk-inputs: package.json, node_modules/@workos-inc/widgets/dist/esm/**/*.js
/**
 * @vitest-environment node
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import ts from 'typescript-api'
import { describe, expect, it } from 'vitest'
import { membersWidgetCopy } from '@/i18n/namespaces/members-widget'
import { organizationCopy } from '@/i18n/namespaces/organization'

const WIDGETS = join(process.cwd(), 'node_modules/@workos-inc/widgets/dist/esm')
const MENU = '⋯'

const parse = (file: string): ts.SourceFile =>
  ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, false, ts.ScriptKind.JS)

const boxMessages = (): Map<string, string> => {
  const messages = new Map<string, string>()
  const seen = new Set<string>()
  const read = (file: string): void => {
    if (seen.has(file) || !existsSync(file)) return
    seen.add(file)
    const visit = (node: ts.Node): void => {
      if (ts.isObjectLiteralExpression(node)) {
        const text = (name: string): string | undefined => {
          const found = node.properties.find(
            (property) => ts.isPropertyAssignment(property) && ts.isIdentifier(property.name) && property.name.text === name,
          ) as ts.PropertyAssignment | undefined
          return found && ts.isStringLiteralLike(found.initializer) ? found.initializer.text : undefined
        }
        const id = text('id')
        const message = text('defaultMessage')
        if (id !== undefined && message !== undefined) messages.set(id, message)
      }
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text.startsWith('.')) {
        read(join(dirname(file), node.moduleSpecifier.text))
      }
      ts.forEachChild(node, visit)
    }
    visit(parse(file))
  }
  read(join(WIDGETS, 'users-management.client.js'))
  return messages
}

const quoted = (sentence: string): string[] => [...sentence.matchAll(/[„“]([^“”]+)[“”]/g)].map(([, words]) => words)

const REMOVAL = { en: ['Remove user', 'Remove', 'Cancel'], de: ['Person entfernen', 'Entfernen', 'Abbrechen'] }

describe('the box of the sign-in service where people are removed', () => {
  it('has words of ours in both languages for everything it can say', () => {
    const box = [...boxMessages().keys()].sort()
    expect(box.length).toBeGreaterThan(70)
    for (const { messages } of Object.values(membersWidgetCopy.messages)) {
      expect(Object.keys(messages).sort()).toEqual(box)
    }
  })

  it('says in English what it said before', () => {
    const english: Record<string, string> = membersWidgetCopy.messages.en.messages
    for (const [id, message] of boxMessages()) expect(english[id]).toBe(message.replaceAll("''", "'"))
  })

  it.each(['en', 'de'] as const)('is described in %s only with buttons it really has, and the one to remove someone', (locale) => {
    const sentence = organizationCopy.messages[locale].members.description
    const labels = quoted(sentence).filter((label) => label !== MENU)
    expect(quoted(sentence)).toContain(MENU)
    expect(labels).toEqual(expect.arrayContaining(REMOVAL[locale]))
    const box = new Set<string>(Object.values(membersWidgetCopy.messages[locale].messages))
    expect(labels.filter((label) => !box.has(label))).toEqual([])
  })

  it.each(Object.entries(organizationCopy.messages))('names no service by its brand in %s', (_locale, dictionary) => {
    expect(dictionary.members.description).not.toMatch(/WorkOS/i)
  })
})
