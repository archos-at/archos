import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const WORKSPACE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASELINE_FILE = path.join(WORKSPACE, 'eslint-rules', 'click-label-baseline.json')
const CONTROLS = new Set(['button', 'Button', 'BusyButton'])
const LABELS = new Set(['data-attr', 'data-testid'])

function loadBaseline() {
  if (process.env.CLICK_LABEL_BASELINE === 'none') return {}
  try {
    return JSON.parse(fs.readFileSync(BASELINE_FILE, 'utf8'))
  } catch {
    return {}
  }
}

const baseline = loadBaseline()

function names(element) {
  return element.attributes.filter((item) => item.type === 'JSXAttribute').map((item) => item.name.name)
}

export function needsLabel(element) {
  if (element.attributes.some((item) => item.type === 'JSXSpreadAttribute')) return false
  const props = names(element)
  if (props.some((name) => LABELS.has(name))) return false
  const tag = element.name.type === 'JSXIdentifier' ? element.name.name : null
  return CONTROLS.has(tag) || props.includes('onClick')
}

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: { description: 'A control a person clicks carries a click label, so PostHog can count its use' },
    schema: [],
    messages: {
      unlabelled:
        'This control has no `data-attr` (or `data-testid`), so PostHog cannot tell its clicks apart. Name it `<area>-<thing>-<verb>` and place the label in configs/product-features.yaml. This file had {{allowed}} unlabelled controls; it may not gain one.',
    },
  },

  create(context) {
    if (/\.(spec|test)\.[jt]sx?$|[\\/]tests[\\/]/.test(context.filename)) return {}
    const found = []
    return {
      JSXOpeningElement(element) {
        if (needsLabel(element)) found.push(element)
      },
      'Program:exit'() {
        const file = path.relative(WORKSPACE, context.filename).split(path.sep).join('/')
        const allowed = baseline[file] ?? 0
        if (found.length <= allowed) return
        for (const node of found) context.report({ node, messageId: 'unlabelled', data: { allowed: String(allowed) } })
      },
    }
  },
}
