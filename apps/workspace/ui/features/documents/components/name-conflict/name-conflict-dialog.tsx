'use client'

import type { JSX } from 'react'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { WhileOpen } from '@/components/ui/while-open'
import { useTranslations } from '@/i18n'
import { filesCopy } from '@/i18n/namespaces/files'
import { choicesOf, type ConflictChoice, type ConflictRow } from '../../lib/name-conflict'
import type { AskedQuestion, ConflictAnswer, NameConflictPrompt } from '../../hooks/use-name-conflict-prompt'
import { NameConflictList } from './name-conflict-list'

export function NameConflictDialog({ prompt }: { prompt: Pick<NameConflictPrompt, 'question' | 'resolve'> }): JSX.Element {
  const t = useTranslations(filesCopy)
  const { question, resolve } = prompt
  const contentRef = useRef<HTMLDivElement>(null)
  const only = question?.operation === 'copy' && question.rows.length === 1 ? question.rows[0] : null

  return (
    <>
      <WhileOpen value={only}>{(row, open) => <OneCopy row={row} open={open} onAnswer={(choice) => resolve(choice && new Map([[row.key, choice]]))} />}</WhileOpen>
      <Dialog open={question !== null && !only} onOpenChange={(open) => !open && resolve(null)}>
        <DialogContent
          ref={contentRef}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            contentRef.current?.focus()
          }}
          className="flex max-h-[min(44rem,90dvh)] flex-col gap-0 p-0 outline-none! sm:max-w-xl"
          closeLabel={t('nameConflicts.dialog.cancel')}
          data-testid="name-conflict-dialog"
          data-operation={question?.operation ?? 'upload'}
        >
          {question && !only && <QuestionBody key={question.id} question={question} resolve={resolve} />}
        </DialogContent>
      </Dialog>
    </>
  )
}

function OneCopy({ row, open, onAnswer }: { row: ConflictRow; open: boolean; onAnswer: (choice: ConflictChoice | null) => void }): JSX.Element {
  const t = useTranslations(filesCopy)
  const safe = useRef<HTMLButtonElement>(null)
  const there = row.existingName ?? row.name
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onAnswer(null)}>
      <DialogContent
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          safe.current?.focus()
        }}
        closeLabel={t('nameConflicts.dialog.cancel')}
        data-testid="name-conflict-dialog"
        data-operation="copy"
      >
        <DialogHeader>
          <DialogTitle className="pr-8 leading-snug text-balance [overflow-wrap:anywhere]">{row.samePlan ? t('nameConflicts.oneCopy.similarTitle') : t('nameConflicts.oneCopy.title', { name: there })}</DialogTitle>
          <DialogDescription className="[overflow-wrap:anywhere]">{row.samePlan ? t('nameConflicts.oneCopy.similarDescription', { file: row.path.slice(row.path.lastIndexOf('/') + 1), name: there }) : t('nameConflicts.oneCopy.description', { name: row.keepBothAs })}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          {choicesOf(row).includes('replace') && (
            <Button variant="secondary" onClick={() => onAnswer('replace')} data-attr="name-conflict-one-replace" data-testid="name-conflict-one-replace">
              {t('nameConflicts.oneCopy.replace')}
            </Button>
          )}
          <Button ref={safe} onClick={() => onAnswer('keep_both')} data-attr="name-conflict-one-both" data-testid="name-conflict-one-both">
            {t('nameConflicts.keepBoth')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function QuestionBody({
  question,
  resolve,
}: {
  question: AskedQuestion
  resolve: (choices: ConflictAnswer | null) => void
}): JSX.Element {
  const t = useTranslations(filesCopy)
  const [choices, setChoices] = useState<ReadonlyMap<string, ConflictChoice>>(
    () => new Map(question.rows.map((row) => [row.key, row.choice]))
  )
  const rows = question.rows.map((row) => ({ ...row, choice: choices.get(row.key) ?? row.choice }))
  const { operation } = question
  const plans = rows.filter(({ samePlan }) => samePlan).length
  const asked = plans === 0 ? null : plans === rows.length ? (['title', 'description'] as const) : (['mixedTitle', 'mixedDescription'] as const)
  const sending = rows.filter((row) => row.choice !== 'skip').length

  return (
    <>
      <DialogHeader className="pt-6 pr-12 pb-4 pl-4 text-left sm:pr-14 sm:pl-6">
        <DialogTitle className="leading-snug">
          {asked ? t(`nameConflicts.samePlan.${asked[0]}`, { count: rows.length }) : t(`nameConflicts.dialog.${operation}Title`, { count: rows.length, folder: question.folderName })}
        </DialogTitle>
        <DialogDescription>{t(asked ? `nameConflicts.samePlan.${asked[1]}` : 'nameConflicts.dialog.description')}</DialogDescription>
      </DialogHeader>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pt-1 pb-3 sm:px-6">
        <NameConflictList
          rows={rows}
          operation={operation}
          onChoose={(keys, choice) =>
            setChoices((previous) => new Map([...previous, ...keys.map((key) => [key, choice] as const)]))
          }
        />
      </div>
      <DialogFooter className="border-t px-4 pt-4 pb-6 sm:px-6">
        {operation !== 'copy' && (
          <Button variant="secondary" onClick={() => resolve(null)}>
            {t('nameConflicts.dialog.cancel')}
          </Button>
        )}
        <Button onClick={() => resolve(new Map(rows.map((row) => [row.key, row.choice])))} data-testid="name-conflict-confirm">
          {sending === 0 ? t('nameConflicts.dialog.skipAll') : t(`nameConflicts.dialog.${operation}Confirm`, { count: sending })}
        </Button>
      </DialogFooter>
    </>
  )
}
