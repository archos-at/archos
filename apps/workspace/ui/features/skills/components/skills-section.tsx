'use client'

import type { JSX, Ref } from 'react'
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { Library, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { WhileOpen } from '@/components/ui/while-open'
import { PresentRows } from '@/components/motion/presence-list'
import { useHeightGlide } from '@/components/motion/height-glide'
import { useSwapFade } from '@/hooks/use-swap-fade'
import { ActionMenu, type ActionMenuEntry } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { LoadError } from '@/components/ui/load-error'
import { SectionLabel } from '@/components/ui/section-label'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useTranslations } from '@/i18n'
import { skillsCopy } from '@/i18n/namespaces/skills'
import { cn } from '@/lib/utils'
import {
  createSkillCategory,
  deleteSkill,
  deleteSkillCategory,
  listSkills,
  setCuratedSkillEnabled,
  updateSkill,
  updateSkillCategory,
  type SkillCategoryListItem,
  type SkillListItem,
  type SkillScope,
} from '@/adapters/api/skills-client'
import { capturePosthog } from '@/lib/analytics/posthog'
import type { SkillsInReach } from '../lib/skills-in-reach'
import { SkillCategoryManager } from './skill-category-manager'
import { SkillDetail } from './skill-detail'

const loadSkillEditor = () => import('./skill-editor-dialog')

// A chunk the page has to wait for while hydrating lets the shell's first updates swap the page for its placeholder.
const LazySkillEditorDialog = dynamic(() => loadSkillEditor().then((module) => module.SkillEditorDialog), { ssr: false })

export interface SkillsSectionProps {
  holder: SkillScope
  projectId?: string
  canWrite: boolean
  initial?: SkillsInReach
}

function rowKey(skill: SkillListItem): string {
  return skill.id ?? `platform:${skill.name}`
}

export function SkillsSection({ holder, projectId, canWrite, initial }: SkillsSectionProps): JSX.Element {
  const t = useTranslations(skillsCopy)
  const [skills, setSkills] = useState<SkillListItem[] | null>(initial?.skills ?? null)
  const [categories, setCategories] = useState<SkillCategoryListItem[]>(initial?.categories ?? [])
  const [error, setError] = useState(false)
  const [editor, setEditor] = useState<{ open: boolean; skill: SkillListItem | null; key: number }>({
    open: false,
    skill: null,
    key: 0,
  })
  const [selected, setSelected] = useState<string | null>(null)
  const [confirm, setConfirm] = useState<SkillListItem | null>(null)
  const [busy, setBusy] = useState<string[]>([])
  const [categoriesOpen, setCategoriesOpen] = useState(false)

  const load = useCallback(() => {
    setError(false)
    listSkills(projectId)
      .then((result) => {
        setSkills(result.skills)
        setCategories(result.categories)
      })
      .catch(() => setError(true))
  }, [projectId])

  const known = initial !== undefined
  useEffect(() => {
    if (!known) load()
  }, [known, load])

  useEffect(() => {
    if (canWrite) void loadSkillEditor().catch(() => undefined)
  }, [canWrite])

  const own = useMemo(() => (skills ?? []).filter((skill) => skill.scope === holder), [skills, holder])
  const offers = useMemo(
    () => (holder === 'organization' ? (skills ?? []).filter((skill) => skill.scope === 'platform') : []),
    [skills, holder],
  )
  const alsoInReach = useMemo(
    () =>
      holder === 'project'
        ? (skills ?? []).filter((skill) => skill.scope !== 'project' && skill.enabled && !skill.shadowedBy)
        : [],
    [skills, holder],
  )
  const selectedSkill = (skills ?? []).find((skill) => rowKey(skill) === selected) ?? null
  const categoryName = (id: string | null) =>
    id ? (categories.find((category) => category.id === id)?.name ?? null) : null

  const contentRef = useRef<HTMLDivElement>(null)
  const stateKey = error ? 'error' : skills === null ? 'loading' : 'ready'
  useSwapFade(contentRef, stateKey)

  const toggle = async (skill: SkillListItem, enabled: boolean) => {
    const key = rowKey(skill)
    setBusy((current) => [...current, key])
    setSkills((prev) => prev?.map((row) => (rowKey(row) === key ? { ...row, enabled } : row)) ?? prev)
    try {
      if (skill.id) await updateSkill(skill.id, { enabled })
      else await setCuratedSkillEnabled(skill.name, enabled)
      capturePosthog('skill_enabled_changed', { scope: skill.scope, enabled })
    } catch {
      setSkills((prev) => prev?.map((row) => (rowKey(row) === key ? { ...row, enabled: !enabled } : row)) ?? prev)
      toast.error(t('editor.saveError'))
    } finally {
      setBusy((current) => current.filter((entry) => entry !== key))
    }
  }

  const remove = async () => {
    if (!confirm?.id) return
    const doomed = confirm
    setBusy((current) => [...current, rowKey(doomed)])
    try {
      await deleteSkill(doomed.id!)
      capturePosthog('skill_deleted', { scope: doomed.scope })
      setConfirm(null)
      setSelected(null)
      setSkills((prev) => prev?.filter((row) => row.id !== doomed.id) ?? prev)
    } catch {
      toast.error(t('editor.saveError'))
    } finally {
      setBusy((current) => current.filter((entry) => entry !== rowKey(doomed)))
    }
  }

  const openEditor = (skill: SkillListItem | null) =>
    setEditor((current) => ({ open: true, skill, key: current.key + 1 }))

  const row = (skill: SkillListItem, editable: boolean, showHolder = false) => (
    <SkillRow
      key={rowKey(skill)}
      skill={skill}
      editable={editable}
      showHolder={showHolder}
      busy={busy.includes(rowKey(skill))}
      onOpen={() => setSelected(rowKey(skill))}
      onToggle={(next) => void toggle(skill, next)}
      onEdit={() => openEditor(skill)}
      onDelete={() => setConfirm(skill)}
    />
  )

  return (
    <Card data-testid={`skills-section-${holder}`}>
      <CardHeader>
        <div className="flex items-start justify-between gap-3 phone:flex-col">
          <div className="min-w-0 space-y-1.5">
            <CardTitle className="flex items-center gap-2">
              {t(`section.${holder}.title`)}
            </CardTitle>
            <CardDescription>{t(`section.${holder}.description`)}</CardDescription>
          </div>
          {canWrite && (
            <div className="flex shrink-0 items-center gap-1">
              {holder === 'organization' && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-muted-foreground"
                  onClick={() => setCategoriesOpen(true)}
                >
                  <Library className="size-3.5" aria-hidden />
                  {t('toolbox.categories.button')}
                </Button>
              )}
              <Button size="sm" variant="secondary" onClick={() => openEditor(null)} data-testid="new-skill">
                <Plus className="size-4" aria-hidden />
                {t('toolbox.newSkill')}
              </Button>
            </div>
          )}
        </div>
      </CardHeader>
      <CardContent>
        <div ref={contentRef}>
          {skills === null && !error && <Skeleton className="h-16 w-full rounded-md" />}
          {error && <LoadError title={t('toolbox.loadError')} onRetry={load} />}
          {skills !== null && !error && (
            <div className="flex flex-col gap-6">
              {own.length > 0 ? (
                <ul className="arrives divide-y" aria-label={t(`section.${holder}.title`)}>
                  <PresentRows>
                    {own.map((skill) => row(skill, skill.canEdit))}
                  </PresentRows>
                </ul>
              ) : (
                <p className="arrives text-muted-foreground text-sm" data-testid="skills-empty">
                  {t(`section.${holder}.empty`)}
                </p>
              )}
              {offers.length > 0 && (
                <div>
                  <SectionLabel>{t('curated.origin')}</SectionLabel>
                  <ul className="mt-1 divide-y">
                    {offers.map((skill) => row(skill, canWrite))}
                  </ul>
                </div>
              )}
              {alsoInReach.length > 0 && (
                <div>
                  <SectionLabel>{t('section.project.alsoInReach')}</SectionLabel>
                  <ul className="mt-1 divide-y">
                    {alsoInReach.map((skill) => row(skill, false, true))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </CardContent>

      <SkillDetail
        skill={selectedSkill}
        categoryName={selectedSkill ? categoryName(selectedSkill.categoryId) : null}
        open={selected !== null}
        canManage={selectedSkill?.scope === 'platform' ? canWrite && holder === 'organization' : (selectedSkill?.canEdit ?? false)}
        onEdit={(skill) => {
          setSelected(null)
          openEditor(skill)
        }}
        onToggle={(skill, enabled) => void toggle(skill, enabled)}
        onDelete={(skill) => setConfirm(skill)}
        toggling={selectedSkill ? busy.includes(rowKey(selectedSkill)) : false}
        onClose={() => setSelected(null)}
      />

      {editor.key > 0 && (
        <LazySkillEditorDialog
          key={editor.key}
          open={editor.open}
          onOpenChange={(open) => setEditor((current) => ({ ...current, open }))}
          skill={editor.skill}
          holder={editor.skill ? undefined : { scope: holder, ...(projectId ? { projectId } : {}) }}
          categories={categories}
          onSaved={() => {
            setEditor((current) => ({ ...current, open: false }))
            load()
          }}
        />
      )}

      <WhileOpen value={confirm}>
        {(doomed, open) => (
          <ConfirmDialog
            open={open}
            onOpenChange={(next) => !next && setConfirm(null)}
            tone="destructive"
            title={t('editor.deleteTitle')}
            description={t('editor.deleteDescription', { name: doomed.name })}
            confirmLabel={t('editor.deleteConfirm')}
            cancelLabel={t('editor.cancel')}
            pending={busy.includes(rowKey(doomed))}
            onConfirm={remove}
          />
        )}
      </WhileOpen>

      {holder === 'organization' && canWrite && (
        <SkillCategoryManager
          open={categoriesOpen}
          onOpenChange={setCategoriesOpen}
          categories={categories.filter((category) => category.scope === 'org')}
          counts={Object.fromEntries(
            categories.map((category) => [category.id, own.filter((skill) => skill.categoryId === category.id).length]),
          )}
          onCreate={async (input) => createSkillCategory(input)}
          onRename={async (id, name) => updateSkillCategory(id, { name })}
          onDelete={async (id) => deleteSkillCategory(id)}
          onChanged={load}
        />
      )}
    </Card>
  )
}

function SkillRow({
  ref,
  skill,
  editable,
  showHolder,
  busy,
  onOpen,
  onToggle,
  onEdit,
  onDelete,
}: {
  ref?: Ref<HTMLLIElement>
  skill: SkillListItem
  editable: boolean
  showHolder: boolean
  busy: boolean
  onOpen: () => void
  onToggle: (enabled: boolean) => void
  onEdit: () => void
  onDelete: () => void
}): JSX.Element {
  const t = useTranslations(skillsCopy)
  const rowRef = useRef<HTMLLIElement>(null)
  useImperativeHandle(ref, () => rowRef.current as HTMLLIElement)
  const note = !skill.enabled
    ? t('toolbox.origin.disabled')
    : skill.shadowedBy
      ? t('toolbox.holder.shadowedBy', { holder: t(`toolbox.holder.${skill.shadowedBy}`) })
      : null
  useHeightGlide(rowRef, note ?? '')
  const menu: ActionMenuEntry[] = [
    { type: 'item', id: 'edit', label: t('toolbox.actions.edit'), icon: Pencil, onSelect: onEdit },
    {
      type: 'item',
      id: 'delete',
      label: t('toolbox.actions.delete'),
      icon: Trash2,
      variant: 'destructive',
      onSelect: onDelete,
    },
  ]
  return (
    <li ref={rowRef} className="flex items-center gap-3 py-3" data-testid="skill-row">
      <div className={cn('min-w-0 flex-1 transition-opacity duration-quick ease-out', !skill.enabled && 'opacity-60')}>
        <button
          type="button"
          onClick={onOpen}
          data-attr="skill-open"
          className="max-w-full truncate rounded-sm text-left font-mono text-sm font-medium hover:underline focus-visible:ring-2"
          aria-label={t('toolbox.actions.openAria', { name: skill.name })}
        >
          <span aria-hidden className="text-muted-foreground">
            /
          </span>
          {skill.name}
        </button>
        <p className="text-muted-foreground line-clamp-1 text-sm">{skill.description}</p>
        {(note || showHolder) && (
          <p className="arrives text-muted-foreground mt-0.5 text-xs" data-testid="skill-note">
            {[showHolder ? t(`toolbox.holder.${skill.scope}`) : null, note]
              .filter(Boolean)
              .join(' · ')}
          </p>
        )}
      </div>
      {editable && (
        <Switch
          checked={skill.enabled}
          disabled={busy}
          onCheckedChange={onToggle}
          data-attr="skill-toggle"
          aria-label={t('toolbox.actions.enabledAria', { name: skill.name })}
        />
      )}
      {editable && skill.id && (
        <ActionMenu
          mode="dropdown"
          entries={menu}
          trigger={
            <Button
              variant="ghost"
              size="icon"
              className="text-muted-foreground size-8"
              aria-label={t('section.rowActions', { name: skill.name })}
            >
              <MoreHorizontal className="size-4" aria-hidden />
            </Button>
          }
        />
      )}
    </li>
  )
}
