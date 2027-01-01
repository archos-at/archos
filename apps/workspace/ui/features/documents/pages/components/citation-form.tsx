'use client'

import { useId, useRef, useState, type FormEvent, type JSX, type KeyboardEvent, type RefObject } from 'react'
import { toast } from 'sonner'
import { ArrowLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { Textarea } from '@/components/ui/textarea'
import { useTypedTextGuard } from '@/components/ui/unsaved-edit-confirm'
import { useCorpusFiles } from '@/features/knowledge/corpus-files'
import { useIsMobileOnceKnown } from '@/hooks/use-is-mobile-once-known'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { documentTitle } from '@/lib/documents/display-name'
import { fetchDocumentRow } from '@/lib/documents/level-client'
import { isTextFileName } from '@/lib/documents/text-file-name'
import { citedPlace } from '@/lib/pages/cited-place'
import type { PageView } from '@/lib/pages/page-wire'
import { cn } from '@/lib/utils'
import { labelOf, securely, titleIn, withinWorkspace, type PlaceWritten } from '../lib/citation-place'
import type { PageSource } from '../lib/cited-documents'
import { MAX_QUOTE_CHARACTERS, NO_CITATION, citationIn, type PageCitation } from '../lib/page-citations'
import { guidelinesNamed } from '../lib/guidelines-named'
import { documentIdIn } from '../lib/page-elements'
import { LinkField, type PageLink } from './link-field'

interface Chosen {
  readonly document: string | null
  readonly url: string | null
  readonly title: string
  readonly hasSheets: boolean
}

export interface CitationFormStart {
  readonly citation: PageCitation
  readonly source: PageSource | undefined
}

const GUIDELINES_SHOWN = 4
const PANEL = 'w-88 max-w-[calc(100vw-1rem)]'

function usePlaceWritten(): PlaceWritten {
  const t = useTranslations(pagesCopy)
  return (place) => citedPlace(place, t)
}

const siteOf = (address: string): string => new URL(address).hostname.replace(/^www\./, '')

function chosenBefore({ citation, source }: CitationFormStart, written: PlaceWritten): Chosen {
  const { document, url } = citation
  const title = source?.found && !url ? source.ref.document.title : titleIn(citation, written)
  return { document, url, title, hasSheets: !url && !isTextFileName(source?.ref.document.fileName) }
}

/** A source for the words before the caret: which document or address, then where in it and what it says there. */
export function CitationForm({
  anchor,
  page,
  start,
  onDone,
  onLeave,
}: {
  anchor: RefObject<{ getBoundingClientRect: () => DOMRect }>
  page: PageView
  start: CitationFormStart | null
  onDone: (citation: PageCitation) => void
  onLeave: () => void
}): JSX.Element {
  const t = useTranslations(pagesCopy)
  const written = usePlaceWritten()
  const [chosen, setChosen] = useState<Chosen | null>(() => start && chosenBefore(start, written))
  const [isChoosing, setIsChoosing] = useState(start === null)
  const corpusFiles = useCorpusFiles()
  const guard = useTypedTextGuard((open) => !open && onLeave())

  const choose = async ({ href, title, hasSheets }: PageLink): Promise<void> => {
    const address = securely(withinWorkspace(href, window.location.origin))
    const document = documentIdIn(address)
    if (document) {
      const row = title ? null : await fetchDocumentRow(document).catch(() => null)
      const name = title ?? (row && documentTitle(row))
      if (!name) return void toast.error(t('citations.notFound'))
      setChosen({ document, url: null, title: name, hasSheets: hasSheets ?? !isTextFileName(row?.filename) })
    } else if (/^https:/i.test(address)) setChosen({ document: null, url: address, title: siteOf(address), hasSheets: false })
    else return void toast.error(t('citations.notFound'))
    setIsChoosing(false)
  }

  return (
    <>
      <Popover open onOpenChange={guard.onOpenChange}>
        <PopoverAnchor virtualRef={anchor} />
        <PopoverContent align="start" className={cn(PANEL, 'p-0')} aria-label={t(start ? 'citations.edit' : 'citations.add')} data-testid="page-citation-form" onCloseAutoFocus={(event) => event.preventDefault()}>
          {isChoosing || !chosen ? (
            <LinkField
              current={null}
              page={page}
              purpose="citation"
              withOwn={page.scope === 'personal'}
              className="w-full max-w-none shadow-none"
              guidelines={(query) => guidelinesNamed(corpusFiles, query, GUIDELINES_SHOWN)}
              onLink={(link) => void choose(link)}
              onGuideline={({ fileName, title }) => {
                setChosen({ document: fileName, url: null, title, hasSheets: true })
                setIsChoosing(false)
              }}
              onLeave={chosen ? () => setIsChoosing(false) : onLeave}
            />
          ) : (
            <PlaceFields
              key={chosen.document ?? chosen.url}
              chosen={chosen}
              before={start?.citation ?? NO_CITATION}
              action={t(start ? 'citations.save' : 'citations.insert')}
              onInputCapture={guard.onInputCapture}
              onChooseAgain={() => setIsChoosing(true)}
              onDone={({ title, page: at, clause, quote }) => {
                const { document, url } = chosen
                const isSame = start !== null && start.citation.document === document && start.citation.url === url
                const isWhereItWas = isSame && start.citation.page === at && start.citation.clause === clause && title === chosen.title
                const label = isWhereItWas ? start.citation.label : labelOf(title, { page: at, clause }, written)
                const citation = citationIn(label, { document, url, page: at, clause, quote })
                if (citation) onDone(citation)
              }}
            />
          )}
        </PopoverContent>
      </Popover>
      {guard.question}
    </>
  )
}

interface Entered extends Pick<PageCitation, 'page' | 'clause' | 'quote'> {
  readonly title: string
}

function PlaceFields({ chosen, before, action, onInputCapture, onChooseAgain, onDone }: { chosen: Chosen; before: PageCitation; action: string; onInputCapture: (event: FormEvent) => void; onChooseAgain: () => void; onDone: (entered: Entered) => void }): JSX.Element {
  const t = useTranslations(pagesCopy)
  const id = useId()
  const form = useRef<HTMLFormElement>(null)
  const isOnPhone = useIsMobileOnceKnown()
  const { title, url, hasSheets } = chosen
  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    event.stopPropagation()
    const entered = new FormData(event.currentTarget)
    const said = (name: string): string | null => {
      const value = entered.get(name)
      return typeof value === 'string' && value.trim() !== '' ? value.trim() : null
    }
    const page = Number(said('page'))
    onDone({ title: said('title') ?? title, page: Number.isInteger(page) && page > 0 ? page : null, clause: said('clause'), quote: said('quote') })
  }
  const submitOnEnter = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    form.current?.requestSubmit()
  }
  const save = (
    <Button type="submit" size="sm" className={cn(!isOnPhone && 'w-full')} data-attr="page-citation-save">
      {action}
    </Button>
  )
  return (
    <form ref={form} className="animate-arrive space-y-3 p-3" onSubmit={submit} onInputCapture={onInputCapture}>
      <div className="max-md:bg-popover max-md:sticky max-md:top-0 max-md:z-1 flex items-center gap-2">
        <button
          type="button"
          className="hover:bg-hover rounded-control -mx-1 flex min-h-9 min-w-0 flex-1 items-center gap-2 px-1 text-left text-sm font-medium pointer-coarse:min-h-11"
          aria-label={t('citations.chooseAgain', { title })}
          data-attr="page-citation-source"
          onClick={onChooseAgain}
        >
          <ArrowLeft className="text-muted-foreground size-4 shrink-0" aria-hidden />
          <span className="min-w-0 truncate">{title}</span>
        </button>
        {isOnPhone && save}
      </div>
      {url && (
        <Field>
          <FieldLabel htmlFor={`${id}-title`}>{t('citations.title')}</FieldLabel>
          <Input id={`${id}-title`} name="title" defaultValue={title} autoFocus maxLength={200} autoComplete="off" />
        </Field>
      )}
      <div className="flex gap-3">
        {hasSheets && (
          <Field>
            <FieldLabel htmlFor={`${id}-page`}>{t('citations.page')}</FieldLabel>
            <Input id={`${id}-page`} name="page" type="number" inputMode="numeric" min={1} step={1} defaultValue={before.page ?? ''} autoFocus />
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor={`${id}-clause`}>{t('citations.clause')}</FieldLabel>
          <Input id={`${id}-clause`} name="clause" defaultValue={before.clause ?? ''} autoFocus={!hasSheets && !url} maxLength={80} autoComplete="off" />
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor={`${id}-quote`}>{t('citations.quote')}</FieldLabel>
        <Textarea id={`${id}-quote`} name="quote" defaultValue={before.quote ?? ''} maxLength={MAX_QUOTE_CHARACTERS} placeholder={t('citations.quoteHint')} className="max-h-40" onKeyDown={submitOnEnter} />
      </Field>
      {!isOnPhone && save}
    </form>
  )
}
