import { citationKey, type PageCitation } from '@/lib/text/page-citations'
import { INK, SMALL, TINY } from './look'
import { TAB, gap, line, words, type Frame, type PictureParts } from './parts'

export interface SourceOnPaper {
  readonly title: string
  /** Clause and page, as a person names them. */
  readonly place: string
  readonly url: string | null
}

interface CitedPlace {
  readonly number: number
  readonly citation: PageCitation
}

const NUMBER_COLUMN = 24
const ROW = { size: SMALL, before: 3, after: 3 } as const

/** The numbers a page gives its sources, in the order they are cited, and the list of them at its end. */
export class CitedPlaces {
  private readonly places = new Map<string, CitedPlace>()

  constructor(private readonly sources: ReadonlyMap<string, SourceOnPaper>) {}

  numberOf(citation: PageCitation): number {
    const key = citationKey(citation)
    const place = this.places.get(key) ?? { number: this.places.size + 1, citation }
    this.places.set(key, place)
    return place.number
  }

  list(heading: string, parts: PictureParts, frame: Frame): string {
    if (this.places.size === 0) return ''
    const documents = Map.groupBy(this.places.values(), ({ citation }) => citation.document ?? citation.url)
    const rows = [...documents.values()].map((places) => this.document(places, parts, frame))
    return gap(24) + line(words(heading, { size: TINY, ink: INK.muted }), { size: TINY, after: 4, keepNext: true }) + rows.join('')
  }

  private sourceOf({ citation }: CitedPlace): SourceOnPaper {
    return this.sources.get(citationKey(citation)) ?? { title: citation.label, place: '', url: citation.url }
  }

  private document(places: readonly CitedPlace[], parts: PictureParts, frame: Frame): string {
    const [first] = places
    if (!first) return ''
    const { title, url } = this.sourceOf(first)
    const named = parts.linked(words(title, { size: SMALL, underlined: url !== null }), url)
    const row = (number: number, content: string): string => line(words(String(number), { size: SMALL, ink: INK.muted }) + TAB + content, { frame, hanging: NUMBER_COLUMN, ...ROW })
    if (places.length === 1) {
      const { place } = this.sourceOf(first)
      return row(first.number, named + words(place && `, ${place}`, { size: SMALL }))
    }
    const rows = places.map((place) => row(place.number, words(this.sourceOf(place).place || place.citation.label, { size: SMALL })))
    return line(named, { frame, ...ROW, keepNext: true }) + rows.join('')
  }
}
