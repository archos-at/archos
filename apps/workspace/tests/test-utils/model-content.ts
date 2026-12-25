import { NAMING_ATTRIBUTES } from '@/lib/analytics/model-content-scrub'
import { MODEL_CONTENT_ATTRIBUTE } from '@/lib/analytics/posthog-config'

const ownText = (element: Element): string =>
  [...element.childNodes].flatMap((node) => (node.nodeType === Node.TEXT_NODE ? [node.textContent ?? ''] : [])).join('')

/** The elements whose own text or naming attribute would hand one of `names` to product analytics, because no ancestor marks it model content. */
export function namedOutsideModelContent(names: readonly string[], root: ParentNode = document.body): Element[] {
  const named = (text: string | null): boolean => text !== null && names.some((name) => text.includes(name))
  return [...root.querySelectorAll('*')].filter(
    (element) =>
      element.closest(`[${MODEL_CONTENT_ATTRIBUTE}]`) === null &&
      (named(ownText(element)) || NAMING_ATTRIBUTES.some((attribute) => named(element.getAttribute(attribute))))
  )
}
