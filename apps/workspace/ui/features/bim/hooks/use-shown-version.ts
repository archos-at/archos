import { useCallback, useState } from 'react'
import type { Versioned } from '../lib/async-request'
import type { BimViewerElement } from '../lib/model-index'

type Asked = 'not' | 'asked' | 'refused'

/** A newer version beside the drawn one: it waits for a press, is on its way, or could not be drawn. */
export type NewerVersion = 'offered' | 'opening' | 'refused'

const NEWER: Record<Asked, NewerVersion> = { not: 'offered', asked: 'opening', refused: 'refused' }

interface Shown {
  asked: Asked
  modelId: string
  readAt: string | null
  elements: BimViewerElement[]
  openedUrl: string | null
  latestUrl: string | null
}

export interface ShownVersion {
  readAt: string | null
  elements: BimViewerElement[] | null
  sourceUrl: string | null
  /** The file the open canvas is to go on to; it says `onNewerShown` once that is what it draws. */
  newerSourceUrl: string | null
  newer: NewerVersion | null
  showNewer: () => void
  onNewerShown: () => void
  onNewerFailed: () => void
}

/** Drawing and element list change together: a person keeps the version they look at until they ask for the newer one and it is drawn. */
export function useShownVersion(
  modelId: string | null,
  elements: Versioned<BimViewerElement[]>,
  source: Versioned<string>,
  drawn: boolean
): ShownVersion {
  const [held, setHeld] = useState<Shown | null>(null)
  const shown = held?.modelId === modelId ? held : null
  const arrived =
    modelId && elements.data && (!drawn || (source.data && source.readAt === elements.readAt))
      ? { asked: 'not' as const, modelId, readAt: elements.readAt, elements: elements.data, openedUrl: source.data, latestUrl: source.data }
      : null
  const isNewer = shown !== null && arrived !== null && arrived.readAt !== shown.readAt
  const reopened = shown !== null && arrived !== null && !isNewer && (arrived.latestUrl !== shown.latestUrl || arrived.elements !== shown.elements)
  if (arrived && (!shown || reopened || (isNewer && !drawn))) setHeld(arrived)

  const newer = isNewer && drawn ? arrived : null
  const asked = shown?.asked === 'asked' ? newer : null
  const onNewerShown = useCallback(() => {
    if (asked) setHeld((before) => ({ ...asked, openedUrl: before?.openedUrl ?? asked.openedUrl }))
  }, [asked?.readAt, asked?.elements, asked?.latestUrl])
  const answer = useCallback((next: Asked) => setHeld((before) => before && { ...before, asked: next }), [])
  const showNewer = useCallback(() => answer('asked'), [answer])
  const onNewerFailed = useCallback(() => answer('refused'), [answer])
  const presses = { showNewer, onNewerShown, onNewerFailed }

  if (!shown) {
    return { readAt: elements.readAt, elements: elements.data, sourceUrl: source.data, newerSourceUrl: null, newer: null, ...presses }
  }
  const latest = asked?.latestUrl ?? shown.latestUrl
  return {
    readAt: shown.readAt,
    elements: shown.elements,
    sourceUrl: shown.openedUrl,
    newerSourceUrl: latest === shown.openedUrl ? null : latest,
    newer: newer && NEWER[shown.asked],
    ...presses,
  }
}
