import { MODEL_CONTENT_ATTRIBUTE } from './posthog-config'

const MARK = `attr__${MODEL_CONTENT_ATTRIBUTE}`

export const NAMING_ATTRIBUTES = ['aria-label', 'aria-description', 'aria-valuetext', 'title', 'alt', 'placeholder', 'value']
const NAMING_KEYS: ReadonlySet<string> = new Set(['$el_text', ...NAMING_ATTRIBUTES.map((name) => `attr__${name}`)])

const NAMES_IN_CHAIN = new RegExp(
  `(?<=[:"])(?:text|${NAMING_ATTRIBUTES.map((name) => `attr__${name}`).join('|')})="(?:[^"\\\\]|\\\\.)*"`,
  'g'
)

type Properties = Record<string, unknown>

const isElement = (value: unknown): value is Properties => typeof value === 'object' && value !== null

const withoutNames = (element: unknown): unknown =>
  isElement(element) ? Object.fromEntries(Object.entries(element).filter(([key]) => !NAMING_KEYS.has(key))) : element

const passesModelContent = ({ $elements_chain: chain, $elements: elements }: Properties): boolean =>
  (typeof chain === 'string' && chain.includes(`${MARK}=`)) ||
  (Array.isArray(elements) && elements.some((element) => isElement(element) && MARK in element))

export function withoutModelNames<T extends Properties>(properties: T): T {
  if (!passesModelContent(properties)) return properties
  const { $elements_chain: chain, $elements: elements } = properties
  return {
    ...properties,
    ...(typeof chain === 'string' ? { $elements_chain: chain.replace(NAMES_IN_CHAIN, '') } : {}),
    ...(Array.isArray(elements) ? { $elements: elements.map(withoutNames) } : {}),
  }
}
