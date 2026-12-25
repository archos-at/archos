'use client'

import { useState, type JSX, type ReactNode } from 'react'
import Link from 'next/link'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { problemOf, type CadProblem } from '../lib/client'
import { PEOPLE_PATH, SESSIONS_PATH } from '../lib/office'
import { Arrival } from '@/components/motion/height-arrival'

export interface Leaving {
  id: string
  computer: string
  /** Whose it is; null when it is the reader's own. */
  person: string | null
}

const LINK = 'text-foreground underline underline-offset-4'

/** Says what ending a connection stops, what stays, and what to do afterwards, in that order, before it is ended. */
export function EndConnectionDialog({
  leaving,
  onClose,
  onEnd,
}: {
  leaving: Leaving | null
  onClose: () => void
  onEnd: (deviceId: string) => Promise<void>
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const [problem, setProblem] = useState<CadProblem | null>(null)
  const person = leaving?.person ?? null

  const end = async (): Promise<void> => {
    if (!leaving) return
    setProblem(null)
    try {
      await onEnd(leaving.id)
    } catch (error) {
      setProblem(problemOf(error))
      throw error
    }
  }

  return (
    <ConfirmDialog
      open={leaving !== null}
      onOpenChange={(open) => {
        if (open) return
        setProblem(null)
        onClose()
      }}
      title={t('ending.title')}
      description={[leaving?.computer, person].filter(Boolean).join(', ')}
      confirmLabel={t('ending.action')}
      cancelLabel={t('connect.cancel')}
      onConfirm={end}
      confirmTestId="cad-machine-disconnect-confirm"
    >
      <div className="flex flex-col gap-4 pt-2">
        <Points title={t('ending.stops')}>
          <li>{t('ending.stopsAccess')}</li>
          <li>{t('ending.stopsCopies')}</li>
        </Points>
        <Points title={t('ending.stays')}>
          <li>{person === null ? t('ending.staysPersonMine') : t('ending.staysPerson', { person })}</li>
          <li>{t('ending.staysFiles')}</li>
          <li>{t('ending.staysWriting')}</li>
        </Points>
        <Points title={t('ending.after')}>
          <li>{person === null ? t('ending.returnsMine') : t('ending.returns', { person })}</li>
          <li>
            {person === null ? (
              <>
                {t('ending.goneMine')}{' '}
                <Link href={SESSIONS_PATH} className={LINK}>
                  {t('ending.sessionsMine')}
                </Link>
              </>
            ) : (
              <>
                {t('ending.leftTheirs', { person })}{' '}
                <Link href={PEOPLE_PATH} className={LINK}>
                  {t('ending.removePerson')}
                </Link>
              </>
            )}
          </li>
        </Points>
        <Arrival>
          {problem && (
            <p role="alert" className="text-destructive">
              {t(`problems.${problem}`)}
            </p>
          )}
        </Arrival>
      </div>
    </ConfirmDialog>
  )
}

function Points({ title, children }: { title: string; children: ReactNode }): JSX.Element {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-foreground font-medium">{title}</p>
      <ul className="flex list-disc flex-col gap-1 pl-4">{children}</ul>
    </div>
  )
}
