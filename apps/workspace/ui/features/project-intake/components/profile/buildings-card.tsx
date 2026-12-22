'use client'

import type { JSX } from 'react'
import { useState } from 'react'
import { ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react'
import { BusyButton } from '@/components/ui/busy-button'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Input } from '@/components/ui/input'
import { SectionLabel } from '@/components/ui/section-label'
import { useLocale, useTranslations } from '@/i18n'
import { intakeProfileStepCopy } from '@/i18n/namespaces/intake-profile-step'
import {
  MAX_BUILDING_NAME_LENGTH,
  MAX_INTAKE_BUILDINGS,
  type BuildingRequestOperation,
  type DerivationReview,
  type IntakeBuilding,
  type ProposedBuildingView,
} from '@/lib/project-intake/types'
import { usePressed } from '../../hooks/use-pressed'
import { cn } from '@/lib/utils'
import { NoteDot } from '../setup-frame'
import { inputLabel } from './class-card'
import { classInputValue, classOpen, REASON_INPUT_IDS, reasonInputs } from './profile-review'

export type ChangeBuilding = (operation: BuildingRequestOperation) => Promise<string | null>

interface BuildingsCardProps {
  buildings: readonly IntakeBuilding[]
  proposals: readonly ProposedBuildingView[]
  derivations: readonly DerivationReview[]
  canDecide: boolean
  busy: boolean
  onChangeBuilding: ChangeBuilding
  chosen: string | null
  onChoose: (buildingId: string) => void
}

export function BuildingsCard({ buildings, proposals, derivations, canDecide, busy, onChangeBuilding, chosen, onChoose }: BuildingsCardProps): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const [editing, setEditing] = useState<string | null>(null)
  const [removing, setRemoving] = useState<IntakeBuilding | null>(null)
  const [asking, setAsking] = useState(false)
  const [adding, add] = usePressed()
  const removable = canDecide && buildings.length > 1
  const addButton = canDecide && buildings.length < MAX_INTAKE_BUILDINGS && (
    <BusyButton
      type="button"
      variant="inline"
      className="text-muted-foreground touch-target gap-1.5 text-sm font-normal"
      icon={<Plus aria-hidden className="size-3.5" />}
      busy={adding}
      blocked={busy}
      busyLabel={t('buildings.addBusy')}
      title={t('buildings.description')}
      onClick={() =>
        add(async () => {
          const added = await onChangeBuilding({ action: 'add' })
          setEditing(added)
          if (added) onChoose(added)
        })
      }
      data-attr="project-setup-add-building"
    >
      {t('buildings.add')}
    </BusyButton>
  )
  if (buildings.length < 2 && proposals.length === 0) return <div className="px-1 empty:hidden">{addButton}</div>
  return (
    <section
      aria-labelledby="profile-buildings-heading"
      className="bg-card overflow-hidden rounded-surface shadow-xs"
      data-testid="profile-buildings"
    >
      <header className="flex min-h-[52px] items-center justify-between gap-3 px-[18px]">
        <h2 id="profile-buildings-heading" className="text-base font-medium">
          {t('buildings.heading')}
        </h2>
        <span className="text-muted-foreground shrink-0 text-sm tabular-nums">{t('buildings.count', { count: buildings.length })}</span>
      </header>
      <ul>
        {buildings.map((building) => (
          <BuildingRow
            key={building.id}
            building={building}
            derivation={derivations.find((candidate) => candidate.buildingId === building.id) ?? null}
            editing={editing === building.id}
            canDecide={canDecide}
            busy={busy}
            onEdit={(open) => setEditing(open ? building.id : null)}
            onRename={(name) => onChangeBuilding({ action: 'rename', buildingId: building.id, name })}
            onRemove={
              removable
                ? () => {
                    setRemoving(building)
                    setAsking(true)
                  }
                : undefined
            }
            chosen={chosen === building.id}
            onChoose={() => onChoose(building.id)}
          />
        ))}
      </ul>
      {addButton && <div className="border-border/60 border-t px-[18px] py-2.5">{addButton}</div>}
      {proposals.length > 0 && (
        <ProposedBuildings proposals={proposals} canDecide={canDecide} busy={busy} onChangeBuilding={onChangeBuilding} />
      )}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t('buildings.removeTitle', { name: removing?.name ?? '' })}
        description={t('buildings.removeDescription')}
        confirmLabel={t('buildings.removeConfirm')}
        cancelLabel={t('buildings.cancel')}
        confirmTestId="profile-building-remove-confirm"
        onConfirm={async () => {
          if (!removing) return
          if (!(await onChangeBuilding({ action: 'remove', buildingId: removing.id }))) throw new Error('not removed')
        }}
      />
    </section>
  )
}

function ProposedBuildings({
  proposals,
  canDecide,
  busy,
  onChangeBuilding,
}: Pick<BuildingsCardProps, 'proposals' | 'canDecide' | 'busy' | 'onChangeBuilding'>): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  return (
    <div className="bg-desk border-border/60 border-t px-[18px] py-4" data-testid="profile-proposed-buildings">
      <SectionLabel as="h3">{t('buildings.proposed.heading')}</SectionLabel>
      <ul className="divide-border/60 divide-y" title={t('buildings.proposed.description')}>
        {proposals.map((proposal) => (
          <ProposalRow key={proposal.id} proposal={proposal} canDecide={canDecide} busy={busy} onChangeBuilding={onChangeBuilding} />
        ))}
      </ul>
    </div>
  )
}

function ProposalRow({
  proposal,
  canDecide,
  busy,
  onChangeBuilding,
}: { proposal: ProposedBuildingView } & Pick<BuildingsCardProps, 'canDecide' | 'busy' | 'onChangeBuilding'>): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const [confirming, confirm] = usePressed()
  const [dismissing, dismiss] = usePressed()
  const { evidence } = proposal
  const source =
    evidence.page === null
      ? t('buildings.proposed.sourceNoPage', { name: evidence.fileName })
      : t('buildings.proposed.source', { name: evidence.fileName, page: evidence.page })
  return (
    <li
      className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2.5 py-3 last:pb-0"
      data-testid={`profile-proposed-building-${proposal.id}`}
    >
      <div className="min-w-0 flex-1 basis-40">
        <span className="text-[15px] font-medium">{proposal.name}</span>
        <blockquote className="text-muted-foreground mt-1 text-[13px] italic">„{evidence.quote}“</blockquote>
        <p className="text-muted-foreground mt-0.5 text-xs">
          {source}
          {proposal.values > 0 && <> · {t('buildings.proposed.values', { count: proposal.values })}</>}
        </p>
      </div>
      {canDecide && (
        <span className="flex shrink-0 items-center gap-2">
          <BusyButton
            type="button"
            size="sm"
            variant="secondary"
            busy={confirming}
            blocked={busy || dismissing}
            busyLabel={t('buildings.proposed.confirmBusy')}
            aria-label={t('buildings.proposed.confirmAria', { name: proposal.name })}
            onClick={() => confirm(() => onChangeBuilding({ action: 'confirm', proposalId: proposal.id }))}
            data-attr="project-setup-confirm-proposed-building"
          >
            {t('buildings.proposed.confirm')}
          </BusyButton>
          <BusyButton
            type="button"
            size="sm"
            variant="ghost"
            busy={dismissing}
            blocked={busy || confirming}
            busyLabel={t('buildings.proposed.dismissBusy')}
            aria-label={t('buildings.proposed.dismissAria', { name: proposal.name })}
            onClick={() => dismiss(() => onChangeBuilding({ action: 'dismiss', proposalId: proposal.id }))}
            data-attr="project-setup-dismiss-proposed-building"
          >
            {t('buildings.proposed.dismiss')}
          </BusyButton>
        </span>
      )}
    </li>
  )
}

function ClassTile({ derivation }: { derivation: DerivationReview | null }): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const known = derivation !== null && !classOpen(derivation)
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-10 shrink-0 flex-col items-center justify-center rounded-control font-medium leading-none',
        known ? 'bg-primary text-primary-foreground' : 'border-strong text-muted-foreground border border-dashed'
      )}
    >
      {known && !derivation.highRise && <span className="mb-0.5 text-[9px] tracking-[0.06em] opacity-70">{t('class.eyebrow')}</span>}
      <span className="text-lg leading-none">{known ? (derivation.highRise ? t('class.highRiseTile') : derivation.value) : '–'}</span>
    </span>
  )
}

function BuildingFacts({ derivation }: { derivation: DerivationReview }): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const { locale } = useLocale()
  if (classOpen(derivation)) {
    return (
      <span className="text-warning flex items-start gap-1.5">
        <span className="mt-[7px]">
          <NoteDot />
        </span>
        {derivation.missing.length > 0
          ? t('class.missing', { inputs: derivation.missing.map((key) => inputLabel(t, locale, key)).join(', ') })
          : t('buildings.classOpen')}
      </span>
    )
  }
  const facts = reasonInputs(derivation)
    .filter(({ base }) => base !== 'units_over_400')
    .map(({ base, key, value }) => t(`class.reason.${REASON_INPUT_IDS[base]}`, { value: classInputValue(t, locale, key, value) }))
  return <>{[derivation.highRise ? t('class.highRise') : t('buildings.class', { value: derivation.value ?? '' }), ...facts].join(' · ')}</>
}

interface BuildingRowProps {
  building: IntakeBuilding
  derivation: DerivationReview | null
  editing: boolean
  canDecide: boolean
  busy: boolean
  chosen: boolean
  onChoose: () => void
  onEdit: (open: boolean) => void
  onRename: (name: string) => Promise<string | null>
  onRemove?: () => void
}

function BuildingRow({ building, derivation, editing, canDecide, busy, chosen, onChoose, onEdit, onRename, onRemove }: BuildingRowProps): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  return (
    <li
      className={cn('border-border/60 relative flex min-h-[60px] items-center gap-3 border-t px-[18px] py-2.5', chosen ? 'bg-selected' : 'hover:bg-hover')}
      data-testid={`profile-building-${building.id}`}
    >
      {editing ? (
        <NameForm building={building} busy={busy} onRename={onRename} onClose={() => onEdit(false)} />
      ) : (
        <>
          <ClassTile derivation={derivation} />
          <span className="min-w-0 flex-1">
            <button
              type="button"
              aria-pressed={chosen}
              onClick={onChoose}
              data-attr="project-setup-choose-building"
              className="focus-visible:after:ring-ring/60 block text-left text-[15px] font-medium leading-snug after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset"
            >
              {building.name}
            </button>
            {derivation && (
              <span className="text-muted-foreground block text-pretty text-sm">
                <BuildingFacts derivation={derivation} />
              </span>
            )}
          </span>
          {canDecide && chosen ? (
            <span className="relative flex shrink-0 items-center">
              <Button
                type="button"
                size="icon"
                variant="ghost"
                className="text-muted-foreground size-[30px] pointer-coarse:size-11"
                aria-label={t('buildings.renameAria', { name: building.name })}
                title={t('buildings.rename')}
                onClick={() => onEdit(true)}
              >
                <Pencil aria-hidden />
              </Button>
              {onRemove && (
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  className="text-muted-foreground size-[30px] pointer-coarse:size-11"
                  aria-label={t('buildings.removeAria', { name: building.name })}
                  title={t('buildings.remove')}
                  onClick={onRemove}
                >
                  <Trash2 aria-hidden />
                </Button>
              )}
            </span>
          ) : (
            <ChevronRight className="text-muted-foreground size-4 shrink-0" aria-hidden />
          )}
        </>
      )}
    </li>
  )
}

function NameForm({
  building,
  busy,
  onRename,
  onClose,
}: Pick<BuildingRowProps, 'building' | 'busy' | 'onRename'> & { onClose: () => void }): JSX.Element {
  const t = useTranslations(intakeProfileStepCopy)
  const [name, setName] = useState(building.name)
  const [saving, save] = usePressed()
  const trimmed = name.trim()
  const submit = (): void => {
    if (trimmed === building.name) return onClose()
    save(async () => {
      if (await onRename(trimmed)) onClose()
    })
  }
  return (
    <form
      className="flex w-full flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (trimmed.length > 0 && !busy && !saving) submit()
      }}
      onKeyDown={(event) => event.key === 'Escape' && onClose()}
    >
      <Input
        autoFocus
        value={name}
        maxLength={MAX_BUILDING_NAME_LENGTH}
        aria-label={t('buildings.nameLabel')}
        onChange={(event) => setName(event.target.value)}
        onFocus={(event) => event.target.select()}
      />
      <span className="flex items-center gap-2">
        <BusyButton type="submit" size="sm" busy={saving} blocked={busy || trimmed.length === 0} busyLabel={t('buildings.saveBusy')}>
          {t('buildings.save')}
        </BusyButton>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          {t('buildings.cancel')}
        </Button>
      </span>
    </form>
  )
}
