'use client'

import { useEffect, useState, type JSX } from 'react'
import { ChevronRight, KeyRound, Plug } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { EmptyStateDisc } from '@/components/ui/empty-state'
import { Input } from '@/components/ui/input'
import { CopyableValue } from '@/components/ui/copyable-value'
import { SectionLabel } from '@/components/ui/section-label'
import { useLocale, useTranslations } from '@/i18n'
import { cadCopy } from '@/i18n/namespaces/cad'
import { formatTimeOfDay } from '@/lib/format'
import type { CadInstaller } from '@/lib/cad/wire'
import { useHostPairing, useOneTimeCode } from '../hooks/use-pairing'
import { isFirstAsking } from '../lib/first-asking'
import { InstallerOffer } from './installer-offer'

/** Inside the add-on: one press, then the CAD program itself asks the person. */
export function HostPairing({
  connected = false,
  asksByItself = false,
}: {
  connected?: boolean
  /** On this machine's very first visit the question comes without a press; a no is never asked again. */
  asksByItself?: boolean
}): JSX.Element {
  const t = useTranslations(cadCopy)
  const { waiting, problem, connect } = useHostPairing(connected)
  const [pasting, setPasting] = useState(false)
  const [code, setCode] = useState('')
  useEffect(() => {
    if (asksByItself && isFirstAsking()) void connect()
  }, [asksByItself, connect])
  return (
    <div className="flex w-full flex-col items-start gap-4" data-testid="cad-pairing" data-place="inside">
      <EmptyStateDisc icon={Plug} />
      <div className="flex flex-col gap-1.5">
        <h2 className="text-section">{t('connect.insideTitle')}</h2>
        <p className="text-muted-foreground text-sm text-pretty">{t('connect.insideBody')}</p>
      </div>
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
      {problem && (
        <p role="alert" className="text-destructive text-sm">
          {problem === 'not-made' ? t('connect.refused') : t(`problems.${problem}`)}
        </p>
      )}
      {pasting ? (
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
            autoFocus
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
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ml-3.5"
          onClick={() => setPasting(true)}
          data-attr="cad-code-paste"
        >
          {t('connect.paste')}
        </Button>
      )}
    </div>
  )
}

/** In a browser: the file to install, and the code for a machine that cannot sign in by itself. */
export function BrowserPairing({ installers }: { installers: CadInstaller[] }): JSX.Element {
  const t = useTranslations(cadCopy)
  if (installers.length > 0)
    return (
      <div className="flex flex-col gap-4" data-testid="cad-pairing" data-place="outside">
        <InstallerOffer installers={installers} />
        <Collapsible className="group/code flex flex-col">
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="-ml-2 self-start px-2"
              data-attr="cad-code-toggle"
            >
              <ChevronRight
                className="text-muted-foreground duration-quick transition-transform ease-out group-data-[state=open]/code:rotate-90 motion-reduce:transition-none"
                aria-hidden
              />
              {t('connect.codeNeeded')}
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-3 pt-2">
            <p className="text-muted-foreground text-sm text-pretty">{t('connect.stepCode')}</p>
            <OneTimeCode />
          </CollapsibleContent>
        </Collapsible>
      </div>
    )
  return (
    <div className="flex flex-col gap-4" data-testid="cad-pairing" data-place="outside">
      <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm">
        <li>{t('connect.stepOpen')}</li>
        <li>{t('connect.stepSignIn')}</li>
      </ol>
      <p className="text-muted-foreground text-sm text-pretty">{t('connect.stepCode')}</p>
      <OneTimeCode />
    </div>
  )
}

function OneTimeCode(): JSX.Element {
  const t = useTranslations(cadCopy)
  const { locale } = useLocale()
  const { code, over, busy, problem, create } = useOneTimeCode()
  const usable = code !== null && !over
  return (
    <div className="flex flex-col items-start gap-3">
      {usable && (
        <div
          className="bg-desk rounded-surface flex w-full flex-col gap-2 p-4"
          data-testid="cad-code"
        >
          <SectionLabel>{t('connect.codeLabel')}</SectionLabel>
          <CopyableValue value={code.code} className="text-left font-mono text-sm" />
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
