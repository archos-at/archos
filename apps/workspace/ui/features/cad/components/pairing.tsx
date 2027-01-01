'use client'

import { useEffect, useState, type JSX } from 'react'
import { KeyRound } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { CopyableValue } from '@/components/ui/copyable-value'
import { SectionLabel } from '@/components/ui/section-label'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { formatTimeOfDay } from '@/lib/format'
import { useHostPairing, useOneTimeCode, type PairingProblem } from '../hooks/use-pairing'
import { isFirstAsking } from '../lib/first-asking'
import { StationPicture } from './station-picture'
import { Arrival } from '@/components/motion/height-arrival'

const PAIRING_PROBLEMS = {
  'not-made': 'connect.refused',
  code_refused: 'connect.codeRefused',
  sign_in_unreachable: 'connect.unreachable',
  no_key_store: 'connect.noKeyStore',
} as const

const isPairingsOwn = (problem: PairingProblem): problem is keyof typeof PAIRING_PROBLEMS =>
  Object.hasOwn(PAIRING_PROBLEMS, problem)

export function usePairingProblem(): (problem: PairingProblem) => string {
  const t = useTranslations(cadCopy)
  return (problem) => t(isPairingsOwn(problem) ? PAIRING_PROBLEMS[problem] : `problems.${problem}`)
}

/** Inside the add-on: one press, then the CAD program itself asks the person. */
export function HostPairing({
  asksByItself = false,
}: {
  /** On this machine's very first visit the question comes without a press; a no is never asked again. */
  asksByItself?: boolean
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const { waiting, problem, connect } = useHostPairing()
  const pairingProblem = usePairingProblem()
  const [code, setCode] = useState('')
  useEffect(() => {
    if (asksByItself && isFirstAsking()) void connect()
  }, [asksByItself, connect])
  return (
    <div className="flex w-full flex-col items-center gap-4" data-testid="cad-pairing" data-place="inside">
      <StationPicture kind="not-connected" />
      <h2 className="text-section text-center text-balance">{t('connect.insideTitle')}</h2>
      <BusyButton
        type="button"
        busy={waiting}
        busyLabel={t('connect.insideWaiting')}
        className="max-w-full px-4"
        onClick={() => void connect()}
        data-attr="cad-machine-connect"
      >
        {t('connect.insideAction')}
      </BusyButton>
      <Arrival>
        {problem && (
          <p role="alert" className="text-destructive text-sm">
            {pairingProblem(problem)}
          </p>
        )}
      </Arrival>
      <Arrival className="w-full">
        {problem && (
          <form
            className="flex w-full flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              if (code.trim() && !waiting) void connect(code.trim())
            }}
          >
            <label htmlFor="cad-code" className="text-name">
              {t('connect.pasteLabel')}
            </label>
            <Input
              id="cad-code"
              autoComplete="off"
              spellCheck={false}
              value={code}
              onChange={(event) => setCode(event.target.value)}
              className="font-mono"
            />
            <Button
              type="submit"
              variant="secondary"
              size="sm"
              className="self-start"
              disabled={!code.trim() || waiting}
              data-attr="cad-code-connect"
            >
              {t('connect.pasteAction')}
            </Button>
          </form>
        )}
      </Arrival>
    </div>
  )
}

/** For a machine that cannot sign in by itself. */
export function OneTimeCode(): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const { code, over, busy, problem, create } = useOneTimeCode()
  const usable = code !== null && !over
  return (
    <div className="flex flex-col items-start gap-3">
      <p className="text-muted-foreground text-sm text-pretty">{t('connect.codeWhen')}</p>
      {usable && (
        <div
          className="arrives bg-desk rounded-surface flex w-full flex-col gap-2 p-4"
          data-testid="cad-code"
        >
          <SectionLabel>{t('connect.codeLabel')}</SectionLabel>
          <CopyableValue value={code.code} className="ph-no-capture text-left font-mono text-sm" />
          <p className="text-meta text-muted-foreground">
            {t('connect.codeValid', { time: formatTimeOfDay(code.expiresAt, locale) })}
          </p>
        </div>
      )}
      <div role="status" className="flex flex-col gap-1 empty:hidden">
        {code !== null && over && <p className="text-sm">{t('connect.codeOver')}</p>}
        {problem && <p className="text-destructive text-sm">{t(`problems.${problem}`)}</p>}
      </div>
      {!usable && (
        <BusyButton
          type="button"
          variant="secondary"
          size="sm"
          busy={busy}
          busyLabel={t('connect.create')}
          icon={<KeyRound aria-hidden />}
          onClick={() => void create()}
          data-attr="cad-code-create"
        >
          {t(code ? 'connect.createAgain' : 'connect.create')}
        </BusyButton>
      )}
    </div>
  )
}
