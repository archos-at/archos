'use client'

import { useState, type FC } from 'react'
import { WhileOpen } from '@/components/ui/while-open'
import { ExcerptMargin, OpenPassageButton } from '@/shared/components/MarkdownRenderer/answer-atoms'
import type { ExcerptSourceProps } from '@/shared/components/MarkdownRenderer/answer-block-context'
import type { CitationRef } from '../lib/citations'
import { CitationOpenButton, LocusLine } from './citation-card'
import { useCitationScope } from './CitationScope'
import { SourceDocumentDialog } from './source-preview/source-document-dialog'
import { useCitationTarget } from './source-preview/use-citation-target'

export const CitationExcerptSource: FC<ExcerptSourceProps> = ({ number, stamp }) => {
  const scope = useCitationScope()
  const ref = scope?.referenceFor(stamp?.number ?? number) ?? scope?.referenceFor(number)
  if (!ref) return null
  return <ResolvedExcerptSource citation={atQuote(ref, stamp)} verified={stamp?.status === 'verbatim'} />
}

function atQuote(citation: CitationRef, stamp: ExcerptSourceProps['stamp']): CitationRef {
  if (!stamp || stamp.status !== 'verbatim') return citation
  const base = citation.locus ?? { key: `quote:${stamp.page ?? ''}`, isCited: true }
  return {
    document: citation.document,
    locus: {
      ...base,
      key: `${base.key}#quote`,
      page: stamp.page ?? base.page,
      clause: stamp.clause ?? base.clause,
      snippet: stamp.text,
    },
  }
}

const ResolvedExcerptSource: FC<{ citation: CitationRef; verified: boolean }> = ({ citation, verified }) => {
  const [open, setOpen] = useState(false)
  const { target } = useCitationTarget(citation)
  const openable = target.kind === 'document' || target.kind === 'ris'
  return (
    <>
      <ExcerptMargin
        title={citation.document.title}
        locus={<LocusLine citation={citation} />}
        action={
          !openable ? undefined : verified ? (
            <OpenPassageButton onOpen={() => setOpen(true)} />
          ) : (
            <CitationOpenButton
              tint={citation.document.tint}
              onOpen={() => setOpen(true)}
              className="touch-target pointer-coarse:min-h-0"
            />
          )
        }
      />
      <WhileOpen value={open}>
        {(_, stands) => <SourceDocumentDialog open={stands} citation={citation} onClose={() => setOpen(false)} />}
      </WhileOpen>
    </>
  )
}
