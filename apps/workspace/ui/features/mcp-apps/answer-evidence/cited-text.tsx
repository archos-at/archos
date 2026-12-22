'use client'

import { createContext, use, useMemo, type ReactNode } from 'react'
import Markdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Element, ElementContent, Root, RootContent } from 'hast'
import { FOCUS_RING } from '@/components/ui/focus-ring'
import { useTranslations } from '@/i18n'
import { mcpAppsCopy } from '@/i18n/namespaces/mcp-apps'
import { cn } from '@/lib/utils'

const MARKER = /\[(\d{1,2}(?:\s*,\s*\d{1,2})*)\]/g
const LAST_WORD = /\S{1,40}\s?$/
const CLOSING_MARK = /^[.,;:!?)]+/
const LEFT_AS_WRITTEN = new Set(['a', 'code', 'pre'])

export interface CitedPlace {
  number: number
  block: number
}

const element = (tagName: string, properties: Element['properties'], children: ElementContent[] = []): Element => ({ type: 'element', tagName, properties, children })

function withMarkers(node: ElementContent, block: number, known: ReadonlySet<number>, found: (place: CitedPlace, marker: Element) => void): ElementContent[] {
  if (node.type === 'element') {
    if (LEFT_AS_WRITTEN.has(node.tagName)) return [node]
    return [{ ...node, children: node.children.flatMap((child) => withMarkers(child, block, known, found)) }]
  }
  if (node.type !== 'text') return [node]
  const out: ElementContent[] = []
  let from = 0
  for (const match of node.value.matchAll(MARKER)) {
    const numbers = (match[1] as string).split(',').map(Number)
    if (!numbers.every((number) => known.has(number))) continue
    const before = node.value.slice(from, match.index)
    const word = LAST_WORD.exec(before)?.[0] ?? ''
    const end = match.index + match[0].length
    const stop = CLOSING_MARK.exec(node.value.slice(end))?.[0] ?? ''
    const markers = numbers.map((number) => {
      const marker = element('cite', { dataNumber: number, dataBlock: block })
      found({ number, block }, marker)
      return marker
    })
    out.push(
      { type: 'text', value: before.slice(0, before.length - word.length) },
      element('span', { className: ['whitespace-nowrap'] }, [{ type: 'text', value: word.trimEnd() }, ...markers, { type: 'text', value: stop }]),
    )
    from = end + stop.length
  }
  return from === 0 ? [node] : [...out, { type: 'text', value: node.value.slice(from) }]
}

function citing(known: ReadonlySet<number>, flagged: ReadonlySet<number>, open: CitedPlace | null | undefined) {
  return () => (tree: Root) => {
    const markers: Array<{ place: CitedPlace; marker: Element }> = []
    const marked: RootContent[][] = tree.children.map((child, block) =>
      child.type === 'element' ? withMarkers(child, block, known, (place, marker) => markers.push({ place, marker })) : [child],
    )
    const shown =
      open === undefined
        ? (markers.find(({ place }) => flagged.has(place.number)) ?? markers[0])
        : markers.find(({ place }) => place.number === open?.number && place.block === open.block)
    if (shown) {
      shown.marker.properties.dataOpen = true
      marked[shown.place.block]?.push(element('aside', { dataNumber: shown.place.number }))
    }
    tree.children = marked.flat()
  }
}

interface Citing {
  onOpen: (place: CitedPlace | null) => void
  passageOf: (number: number) => ReactNode
  label: (number: number) => string
  flagged: ReadonlySet<number>
}
const CitingContext = createContext<Citing | null>(null)

function Marker({ number, block, pressed }: CitedPlace & { pressed: boolean }) {
  const t = useTranslations(mcpAppsCopy)
  const citing = use(CitingContext)
  if (!citing) return null
  const { onOpen, label, flagged } = citing
  return (
    <button
      type="button"
      data-testid="answer-evidence-marker"
      aria-expanded={pressed}
      aria-label={t('answerEvidence.marker', { number, name: label(number) })}
      onClick={() => onOpen(pressed ? null : { number, block })}
      className={cn(
        'touch-target mr-0.5 ml-1 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 align-[0.1em] text-[11px] font-semibold tabular-nums transition-colors duration-quick pointer-coarse:h-7 pointer-coarse:min-w-7',
        FOCUS_RING,
        pressed ? 'bg-foreground text-background' : flagged.has(number) ? 'bg-danger-subtle text-error hover:bg-pressed' : 'bg-foreground/10 hover:bg-foreground/20',
      )}
    >
      {number}
    </button>
  )
}

function Passage({ number }: { number: number }) {
  return use(CitingContext)?.passageOf(number) ?? null
}

const COMPONENTS: Components = {
  cite: ({ node }) => <Marker number={Number(node?.properties.dataNumber)} block={Number(node?.properties.dataBlock)} pressed={node?.properties.dataOpen === true} />,
  aside: ({ node }) => <Passage number={Number(node?.properties.dataNumber)} />,
  a: ({ children }) => <span>{children}</span>,
  img: () => null,
  table: ({ children }) => (
    <div className="overflow-x-auto">
      <table className="w-full text-sm [&_td]:border-t [&_td]:py-1.5 [&_td]:pr-4 [&_td]:align-top [&_th]:py-1.5 [&_th]:pr-4 [&_th]:text-left [&_th]:font-medium">{children}</table>
    </div>
  ),
}

interface CitedTextProps extends Citing {
  text: string
  known: ReadonlySet<number>
  open: CitedPlace | null | undefined
}

export function CitedText({ text, known, open, onOpen, passageOf, label, flagged }: CitedTextProps) {
  const plugins = useMemo(() => [citing(known, flagged, open)], [known, flagged, open])
  return (
    <CitingContext value={{ onOpen, passageOf, label, flagged }}>
      <div
        data-testid="answer-evidence-text"
        className="flex flex-col gap-3 text-[15px] leading-relaxed text-pretty [&_h1]:font-medium [&_h2]:font-medium [&_h3]:font-medium [&_h4]:font-medium [&_li]:pl-1 [&_ol]:list-decimal [&_ol]:pl-5 [&_strong]:font-semibold [&_ul]:list-disc [&_ul]:pl-5 [&>*]:min-w-0"
      >
        <Markdown remarkPlugins={[remarkGfm]} rehypePlugins={plugins} components={COMPONENTS}>
          {text}
        </Markdown>
      </div>
    </CitingContext>
  )
}
