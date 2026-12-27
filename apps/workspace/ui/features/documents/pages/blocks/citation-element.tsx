'use client'

import { useMemo, useRef, type JSX } from 'react'
import { NodeViewWrapper, type ReactNodeViewProps } from '@tiptap/react'
import { CitationTitle, CitedMarker } from '@/features/chat/cited-source'
import { useTranslations } from '@/i18n'
import { pagesCopy } from '@/i18n/namespaces/pages'
import { cn } from '@/lib/utils'
import { CitationPeek } from '../components/citation-peek'
import { citationNumbersOf } from '../lib/citation-numbers'
import { isInDoubt, sourcesOfPage } from '../lib/cited-documents'
import { citationKey, citationOfElement } from '../lib/page-citations'
import { SELECTED_BLOCK } from './block-frame'
import { useCitationsOfPage } from './citation-context'

/** Held to the word before it and the sign after it: no line breaks between them. */
const HELD = '\u2060'

const NOT_ANSWERED = new Map()

export function CitationElement({ node, editor, selected, getPos, deleteNode }: ReactNodeViewProps): JSX.Element {
  const t = useTranslations(pagesCopy)
  const wrapper = useRef<HTMLElement>(null)
  const { sources, open, edit } = useCitationsOfPage()
  const citation = useMemo(() => citationOfElement(node), [node])
  const key = citation && citationKey(citation)
  const source = key === null ? undefined : (sources.byKey.get(key) ?? sourcesOfPage(citationNumbersOf(editor.state).cited, NOT_ANSWERED).byKey.get(key))
  const toText = (): void => void editor.view.focus()
  return (
    <NodeViewWrapper as="span" ref={wrapper} style={{ whiteSpace: 'nowrap' }} className={cn('rounded-control', SELECTED_BLOCK)} data-selected={selected} data-testid="page-citation">
      {!source ? (
        String(node.attrs.label)
      ) : (
        <>
          {HELD}
          <CitedMarker
            number={source.number}
            name={source.ref.document.title}
            description={isInDoubt(source) ? t(source.found?.standing === 'absent' ? 'citations.absent' : 'citations.noDocument') : undefined}
            tint={source.isKnown ? source.ref.document.tint : null}
            sheetTitle={<CitationTitle pressedNumber={source.number} document={source.ref.document} />}
            className={cn(isInDoubt(source) && 'border border-dashed border-current')}
            attr="page-citation"
            onKeyDown={(event, peek) => {
              if (event.key !== 'Escape' || peek.open) return
              event.preventDefault()
              toText()
            }}
          >
            {({ presentation, dismiss, leaveFor, openFromMarker }) => (
              <CitationPeek
                source={source}
                presentation={presentation}
                openFromMarker={openFromMarker}
                onOpen={() => {
                  dismiss()
                  open(source.key, wrapper.current?.querySelector('button') ?? null)
                }}
                {...(editor.isEditable && {
                  onEdit: () =>
                    leaveFor(() => {
                      if (wrapper.current) edit(getPos, wrapper.current)
                    }),
                  onRemove: () => {
                    dismiss()
                    deleteNode()
                    toText()
                  },
                })}
              />
            )}
          </CitedMarker>
          {HELD}
        </>
      )}
    </NodeViewWrapper>
  )
}
