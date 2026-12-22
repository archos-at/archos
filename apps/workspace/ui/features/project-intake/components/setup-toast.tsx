import type { JSX } from 'react'
import { ArrowRight, Check, CircleAlert, RefreshCw, X } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { commonCopy } from '@/i18n/namespaces/common'
import { NoteDot } from './setup-frame'

const TOAST_MS = 15_000

interface ToastPress {
  label: string
  onPress: () => void
  icon?: 'next' | 'again'
}

export interface SetupToast {
  id: string
  tone: 'success' | 'warning'
  title: string
  note?: string
  attention?: boolean
  primary: ToastPress
  secondary?: ToastPress
}

const TOAST_CLASS = {
  toast: 'flex w-(--width) items-start gap-3.5 p-5 pr-12 font-sans md:w-[432px] md:right-0',
  title: 'text-[15px] font-medium leading-snug',
  content: 'min-w-0 flex-1',
  description: 'mt-1 text-sm',
}

function ToneMark({ tone }: Pick<SetupToast, 'tone'>): JSX.Element {
  if (tone === 'warning') return <CircleAlert aria-hidden className="text-warning size-6" />
  return (
    <span aria-hidden className="bg-success text-background flex size-6 items-center justify-center rounded-full">
      <Check className="size-3.5" strokeWidth={3} />
    </span>
  )
}

function ToastBody({ id, note, attention = false, primary, secondary }: Omit<SetupToast, 'tone' | 'title'>): JSX.Element {
  const t = useTranslations(commonCopy)
  const press = ({ onPress }: ToastPress) => () => {
    toast.dismiss(id)
    onPress()
  }
  return (
    <div>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        className="text-muted-foreground absolute right-2.5 top-2.5 size-8 pointer-coarse:size-11"
        aria-label={t('actions.close')}
        onClick={() => toast.dismiss(id)}
        data-attr="setup-toast-close"
      >
        <X aria-hidden />
      </Button>
      {note && (
        <p className={attention ? 'text-warning flex items-center gap-2' : 'text-muted-foreground text-pretty'}>
          {attention && <NoteDot />}
          {note}
        </p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={press(primary)} data-attr="setup-toast-primary">
          {primary.icon === 'again' && <RefreshCw aria-hidden />}
          {primary.label}
          {primary.icon === 'next' && <ArrowRight aria-hidden />}
        </Button>
        {secondary && (
          <Button type="button" size="sm" variant="secondary" onClick={press(secondary)} data-attr="setup-toast-secondary">
            {secondary.label}
          </Button>
        )}
      </div>
    </div>
  )
}

export function showSetupToast({ tone, title, ...body }: SetupToast): void {
  toast[tone](title, {
    id: body.id,
    unstyled: true,
    duration: TOAST_MS,
    icon: <ToneMark tone={tone} />,
    classNames: TOAST_CLASS,
    description: <ToastBody {...body} />,
  })
}
