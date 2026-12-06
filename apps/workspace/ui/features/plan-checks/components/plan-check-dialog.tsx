'use client'

import { useId, useMemo, useState, type JSX } from 'react'
import { useRouter } from 'next/navigation'
import { FileText } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SectionLabel } from '@/components/ui/section-label'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTranslations } from '@/i18n'
import { planChecksCopy } from '@/i18n/namespaces/plan-checks'
import { planCheckClient, type PlanCheckClient } from '@/lib/plan-checks/client'
import {
  MAX_CHECK_DOCUMENTS,
  MAX_PURPOSE,
  PLAN_CHECK_ROLES,
  planCheckAppPath,
  type PlanCheckFocus,
  type PlanCheckRole,
  type PlanCheckView,
} from '@/lib/plan-checks/wire'
import { usePlanCheck } from '../hooks/use-plan-check'
import { errorKeyOf } from '../lib/findings'
import { defaultPoints, defaultTitle } from '../lib/plan-defaults'
import { FocusChips } from './focus-chips'
import { PlanCheckPlan } from './plan-check-plan'

/** A file the person chose to compare, as the file list or the review knows it. */
export interface PlanCheckFile {
  documentId: string
  name: string
  versionNumber: number | null
}

export interface PlanCheckDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  projectId: string
  files: readonly PlanCheckFile[]
  client?: PlanCheckClient
}

function ChooseStep({
  files,
  roles,
  setRole,
  focus,
  setFocus,
  purpose,
  setPurpose,
}: {
  files: readonly PlanCheckFile[]
  roles: Record<string, PlanCheckRole>
  setRole: (documentId: string, role: PlanCheckRole) => void
  focus: PlanCheckFocus[]
  setFocus: (focus: PlanCheckFocus[]) => void
  purpose: string
  setPurpose: (purpose: string) => void
}): JSX.Element {
  const t = useTranslations(planChecksCopy)
  const ids = { files: useId(), focus: useId(), purpose: useId() }
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <SectionLabel as="h3" id={ids.files}>
          {t('dialog.files')}
        </SectionLabel>
        <ul aria-labelledby={ids.files} className="flex flex-col" data-testid="plan-check-dialog-files">
          {files.map((file) => {
            const role = roles[file.documentId] ?? 'subject'
            return (
              <li key={file.documentId} className="flex min-h-14 items-center gap-3">
                <FileText className="text-muted-foreground size-4 shrink-0" aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-name truncate">{file.name}</p>
                  <p className="text-meta text-muted-foreground">
                    {file.versionNumber ? t('revision', { number: file.versionNumber }) : t('revisionCurrent')}
                  </p>
                </div>
                <ToggleGroup
                  type="single"
                  segmented
                  size="sm"
                  value={role}
                  onValueChange={(value) => {
                    if (value === 'subject' || value === 'reference') setRole(file.documentId, value)
                  }}
                  aria-label={t('dialog.roleLabel', { name: file.name })}
                  className="shrink-0"
                  data-testid="plan-check-role"
                >
                  {PLAN_CHECK_ROLES.map((key) => (
                    <ToggleGroupItem key={key} value={key} className="px-2.5 text-xs whitespace-nowrap" data-testid={`plan-check-role-${key}`}>
                      {t(`role.${key}`)}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </li>
            )
          })}
        </ul>
      </div>
      <div className="flex flex-col gap-2">
        <SectionLabel as="h3" id={ids.focus}>
          {t('dialog.focus')}
        </SectionLabel>
        <FocusChips value={focus} onChange={setFocus} labelledBy={ids.focus} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor={ids.purpose} className="text-muted-foreground text-xs font-medium">
          {t('dialog.purpose')}
        </Label>
        <Input
          id={ids.purpose}
          value={purpose}
          maxLength={MAX_PURPOSE}
          placeholder={t('dialog.purposePlaceholder')}
          onChange={(event) => setPurpose(event.target.value)}
          data-testid="plan-check-purpose"
        />
      </div>
    </div>
  )
}

function PlanStep({
  projectId,
  check,
  client,
  onClose,
}: {
  projectId: string
  check: PlanCheckView
  client?: PlanCheckClient
  onClose: () => void
}): JSX.Element {
  const router = useRouter()
  const handle = usePlanCheck(projectId, check.id, { initial: check, client })
  const shown = handle.load.state === 'ready' ? handle.load.check : check
  return (
    <PlanCheckPlan
      check={shown}
      busy={handle.busy}
      errorKey={handle.errorKey}
      onSave={handle.save}
      onStart={() => {
        void handle.start().then((started) => {
          if (started) router.push(planCheckAppPath(projectId, started.id))
        })
      }}
      onDiscard={() => {
        void handle.cancel().then(onClose)
      }}
      showOpen
    />
  )
}

/** Check plans: the files, a focus and a purpose, then the check plan the person starts. Nothing runs before "Start". */
export function PlanCheckDialog({ open, onOpenChange, projectId, files, client }: PlanCheckDialogProps): JSX.Element {
  const t = useTranslations(planChecksCopy)
  const api = useMemo(() => client ?? planCheckClient(), [client])
  const chosen = files.slice(0, MAX_CHECK_DOCUMENTS)
  const [roles, setRoles] = useState<Record<string, PlanCheckRole>>({})
  const [focus, setFocus] = useState<PlanCheckFocus[]>([])
  const [purpose, setPurpose] = useState('')
  const [check, setCheck] = useState<PlanCheckView | null>(null)
  const [creating, setCreating] = useState(false)
  const [errorKey, setErrorKey] = useState<string | null>(null)

  const close = (next: boolean) => {
    onOpenChange(next)
    if (!next) {
      setCheck(null)
      setErrorKey(null)
    }
  }

  const create = async () => {
    setCreating(true)
    setErrorKey(null)
    try {
      const made = await api.create(projectId, {
        title: defaultTitle(
          chosen.map((file) => file.name),
          t
        ),
        purpose: purpose.trim() || null,
        focus,
        documents: chosen.map((file) => ({ documentId: file.documentId, role: roles[file.documentId] ?? 'subject' })),
        points: defaultPoints(focus, t),
      })
      setCheck(made)
    } catch (error) {
      setErrorKey(errorKeyOf(error))
    } finally {
      setCreating(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-xl" data-testid="plan-check-dialog">
        <DialogHeader>
          <DialogTitle>{check ? t('plan.heading') : t('dialog.title')}</DialogTitle>
          <DialogDescription>{check ? check.title : t('dialog.intro')}</DialogDescription>
        </DialogHeader>
        {check ? (
          <PlanStep projectId={projectId} check={check} client={client} onClose={() => close(false)} />
        ) : (
          <>
            <ChooseStep
              files={chosen}
              roles={roles}
              setRole={(documentId, role) => setRoles((now) => ({ ...now, [documentId]: role }))}
              focus={focus}
              setFocus={setFocus}
              purpose={purpose}
              setPurpose={setPurpose}
            />
            {errorKey && (
              <p role="alert" className="text-error text-sm">
                {t(errorKey)}
              </p>
            )}
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => close(false)} data-attr="plan-check-dialog-cancel">
                {t('dialog.cancel')}
              </Button>
              <Button
                type="button"
                onClick={() => void create()}
                disabled={creating || chosen.length === 0}
                data-testid="plan-check-review"
              >
                {creating ? t('dialog.creating') : t('dialog.review')}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}
