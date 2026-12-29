'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Skeleton } from '@/components/ui/skeleton'
import { useTranslations } from '@/i18n'
import { collaborationCopy } from '@/i18n/namespaces/collaboration'
import type { AnnotationView } from '@/lib/annotations/types'
import { listAssignmentCandidates } from '@/lib/assignments/client'
import type { InboxMarkClient } from '../hooks/use-mark-answer'

type Candidate = Awaited<ReturnType<typeof listAssignmentCandidates>>[number]

/** Gives a question on a plan to a colleague, who then has it in their inbox instead. */
export function InboxPassOn({ mark, viewerId, markClient, onPassed }: { mark: AnnotationView; viewerId: string | null; markClient: InboxMarkClient; onPassed: () => void }): JSX.Element {
  const t = useTranslations(collaborationCopy)
  const [people, setPeople] = useState<Candidate[] | 'failed' | null>(null)

  const load = (open: boolean): void => {
    if (!open || Array.isArray(people)) return
    setPeople(null)
    listAssignmentCandidates('document', mark.documentId, { access: 'write' }).then(
      (all) => setPeople(all.filter((person) => person.userId !== viewerId)),
      () => setPeople('failed')
    )
  }
  const pass = (person: Candidate): void => {
    markClient.update(mark.documentId, mark.id, { assigneeUserId: person.userId }).then(
      () => {
        toast(t('inbox.passOn.done', { name: person.name }))
        onPassed()
      },
      () => void toast.error(t('inbox.mark.failed'))
    )
  }

  return (
    <DropdownMenu onOpenChange={load}>
      <DropdownMenuTrigger asChild>
        <Button variant="secondary" data-testid="inbox-pass-on" data-attr="inbox-pass-on">
          {t('inbox.passOn.label')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-72 min-w-56 overflow-y-auto">
        {people === null ? (
          <DropdownMenuItem disabled aria-busy="true" aria-label={t('mentions.picker.loading')}>
            <Skeleton className="h-5 w-32" />
          </DropdownMenuItem>
        ) : people === 'failed' ? (
          <DropdownMenuItem disabled>{t('inbox.passOn.failed')}</DropdownMenuItem>
        ) : people.length === 0 ? (
          <DropdownMenuItem disabled>{t('inbox.passOn.nobody')}</DropdownMenuItem>
        ) : (
          people.map((person) => (
            <DropdownMenuItem key={person.userId} onSelect={() => pass(person)}>
              {person.name}
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
