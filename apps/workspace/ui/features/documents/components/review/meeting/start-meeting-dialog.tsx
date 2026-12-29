'use client'

import { useEffect, useState, type JSX } from 'react'
import { Arrival } from '@/components/motion/height-arrival'
import { PersonAvatar } from '@/components/ui/avatar-stack'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useTranslations } from '@/i18n'
import { useBackCloses } from '@/hooks/use-back-closes'
import { reviewMeetingsCopy } from '@/i18n/namespaces/review-meetings'
import { AnnotationRequestError } from '@/lib/annotations/client'
import type { MeetingProposal } from '@/lib/review-meetings/wire'
import type { ReviewMeeting } from '../../../hooks/use-review-meeting'

type State = 'loading' | 'load-failed' | 'idle' | 'sending' | 'failed' | 'running'

export function StartMeetingDialog({
  open,
  onOpenChange,
  documentId,
  me,
  meeting,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  documentId: string
  me: string | null
  meeting: Pick<ReviewMeeting, 'proposal' | 'start'>
}): JSX.Element {
  const t = useTranslations(reviewMeetingsCopy)
  const [proposal, setProposal] = useState<MeetingProposal | null>(null)
  const [sheets, setSheets] = useState<ReadonlySet<string>>(new Set())
  const [present, setPresent] = useState<ReadonlySet<string>>(new Set())
  const [state, setState] = useState<State>('loading')
  const { proposal: readProposal } = meeting

  useEffect(() => {
    if (!open) return
    let live = true
    setState('loading')
    readProposal()
      .then((next) => {
        if (!live) return
        setProposal(next)
        setSheets(new Set(next.sheets.map((sheet) => sheet.documentId)))
        setPresent(new Set(me ? [me] : []))
        setState('idle')
      })
      .catch(() => live && setState('load-failed'))
    return () => {
      live = false
    }
  }, [open, readProposal, me])

  const toggle = (set: ReadonlySet<string>, id: string, on: boolean): ReadonlySet<string> => {
    const next = new Set(set)
    if (on) next.add(id)
    else next.delete(id)
    return next
  }
  const chosen = proposal?.sheets.filter((sheet) => sheets.has(sheet.documentId)) ?? []
  const submit = async () => {
    setState('sending')
    try {
      await meeting.start({ documentIds: chosen.map((sheet) => sheet.documentId), present: [...present] })
      onOpenChange(false)
    } catch (error) {
      setState(error instanceof AnnotationRequestError && error.status === 409 ? 'running' : 'failed')
    }
  }

  useBackCloses(open, () => onOpenChange(false))
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg" data-testid="start-meeting-dialog">
        <DialogHeader>
          <DialogTitle>{t('start.title')}</DialogTitle>
          <DialogDescription>{t('start.description')}</DialogDescription>
        </DialogHeader>
        {state === 'loading' && <p className="text-muted-foreground text-sm">{t('start.loading')}</p>}
        <Arrival>
          {state === 'load-failed' && (
            <p role="alert" className="text-destructive text-sm">
              {t('start.loadFailed')}
            </p>
          )}
        </Arrival>
        {proposal && state !== 'loading' && state !== 'load-failed' && (
          <>
            <fieldset className="flex flex-col gap-1">
              <legend className="text-muted-foreground mb-1 text-xs font-medium">
                {t('start.sheets', { count: chosen.length, names: chosen.map((sheet) => sheet.name).join(', ') })}
              </legend>
              <ul className="flex flex-wrap gap-x-4 gap-y-1">
                {proposal.sheets.map((sheet) => (
                  <li key={sheet.documentId}>
                    <label className="flex min-h-9 items-center gap-2 text-sm pointer-coarse:min-h-11">
                      <Checkbox
                        checked={sheets.has(sheet.documentId)}
                        disabled={sheet.documentId === documentId}
                        onCheckedChange={(checked) => setSheets((set) => toggle(set, sheet.documentId, checked === true))}
                        data-attr="start-meeting-sheet"
                      />
                      {sheet.name}
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>
            <ul className="flex flex-col" data-testid="start-meeting-people">
              {proposal.people.map((person) => (
                <li key={person.personId} className="flex min-h-12 items-center gap-2.5 border-b last:border-b-0">
                  <PersonAvatar person={{ userId: person.personId, name: person.name }} size="sm" />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">
                    {person.name}
                    {(person.personId === me || person.label) && (
                      <span className="text-muted-foreground font-normal">{` · ${person.personId === me ? t('start.you') : person.label}`}</span>
                    )}
                  </span>
                  <label className="text-muted-foreground flex min-h-9 items-center gap-2 text-sm pointer-coarse:min-h-11">
                    {t('start.here')}
                    <Checkbox
                      checked={present.has(person.personId)}
                      disabled={person.personId === me}
                      onCheckedChange={(checked) => setPresent((set) => toggle(set, person.personId, checked === true))}
                      data-attr="start-meeting-present"
                      data-testid="start-meeting-present"
                    />
                  </label>
                </li>
              ))}
            </ul>
          </>
        )}
        <Arrival>
          {(state === 'failed' || state === 'running') && (
            <p role="alert" className="text-destructive text-sm">
              {state === 'running' ? t('start.running') : t('start.failed')}
            </p>
          )}
        </Arrival>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} data-attr="start-meeting-cancel">
            {t('start.cancel')}
          </Button>
          <Button
            type="button"
            disabled={!proposal || state === 'sending' || state === 'loading' || state === 'load-failed' || chosen.length === 0}
            onClick={() => void submit()}
            data-attr="start-meeting-submit"
            data-testid="start-meeting-submit"
          >
            {t('start.start')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
