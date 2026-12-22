import { useCallback, useState } from 'react'
import type { Versioned } from '../lib/async-request'
import type { BimViewerElement } from '../lib/model-index'

interface Shown {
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
  onNewerShown: () => void
}

/** Drawing and element list change together: until the canvas draws the newer version, everything is about the older. */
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
      ? { modelId, readAt: elements.readAt, elements: elements.data, openedUrl: source.data, latestUrl: source.data }
      : null
  const isNewer = shown !== null && arrived !== null && arrived.readAt !== shown.readAt
  const reopened = shown !== null && arrived !== null && !isNewer && (arrived.latestUrl !== shown.latestUrl || arrived.elements !== shown.elements)
  if (arrived && (!shown || reopened || (isNewer && !drawn))) setHeld(arrived)

  const newer = isNewer && drawn ? arrived : null
  const onNewerShown = useCallback(() => {
    if (newer) setHeld((before) => ({ ...newer, openedUrl: before?.openedUrl ?? newer.openedUrl }))
  }, [newer?.readAt, newer?.elements, newer?.latestUrl])

  if (!shown) {
    return { readAt: elements.readAt, elements: elements.data, sourceUrl: source.data, newerSourceUrl: null, onNewerShown }
  }
  const latest = newer?.latestUrl ?? shown.latestUrl
  return {
    readAt: shown.readAt,
    elements: shown.elements,
    sourceUrl: shown.openedUrl,
    newerSourceUrl: latest === shown.openedUrl ? null : latest,
    onNewerShown,
  }
}
