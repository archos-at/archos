'use client'

import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { FileArchive, Lock, Plus, Tags, Trash2, Toolbox } from 'lucide-react'
import { toast } from 'sonner'
import { Arrival } from '@/components/motion/height-arrival'
import { PresentRows } from '@/components/motion/presence-list'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { Switch } from '@/components/ui/switch'
import { SectionCard } from '@/features/platform/components/section-card'
import { usePlatformCan } from '@/features/platform/platform-access'
import { useTranslations } from '@/i18n'
import { platformCopy } from '@/i18n/namespaces/platform'
import { skillsCopy } from '@/i18n/namespaces/skills'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import { cn } from '@/lib/utils'
import {
  createPlatformSkillCategory,
  deletePlatformSkillCategory,
  deletePlatformSkill,
  folderProblemsOf,
  importPlatformSkill,
  listPlatformSkillCategories,
  SkillApiError,
  listPlatformSkills,
  updatePlatformSkillCategory,
  updatePlatformSkill,
  type PlatformSkillItem,
  type SkillCategoryListItem,
} from '@/adapters/api/skills-client'
import { PlatformSkillCreateDialog } from './platform-skill-create-dialog'
import { bytesToBase64, readFileBytes } from './skill-folder'
import { SkillCategoryManager } from '@/features/skills/components/skill-category-manager'

export function PlatformSkillCatalog(): JSX.Element {
  const t = useTranslations(platformCopy)
  const tSkills = useTranslations(skillsCopy)
  const canManage = usePlatformCan(PLATFORM_PERMISSIONS.settingsManage)
  const [skills, setSkills] = useState<PlatformSkillItem[] | null>(null)
  const [categories, setCategories] = useState<SkillCategoryListItem[]>([])
  const [categoriesFailed, setCategoriesFailed] = useState(false)
  const [error, setError] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const router = useRouter()
  const [createOpen, setCreateOpen] = useState(false)
  const [importing, setImporting] = useState(false)
  const [replaceZip, setReplaceZip] = useState<string | null>(null)
  const zipInput = useRef<HTMLInputElement>(null)
  const [pending, setPending] = useState<string[]>([])
  const [categoriesOpen, setCategoriesOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState<PlatformSkillItem | null>(null)
  const [confirmPublish, setConfirmPublish] = useState<PlatformSkillItem | null>(null)
  const loaded = useRef(false)

  const load = useCallback(() => {
    if (loaded.current) setRefreshing(true)
    setCategoriesFailed(false)
    setError(false)
    listPlatformSkills()
      .then((rows) => {
        setSkills(rows)
        loaded.current = true
        listPlatformSkillCategories()
          .then(setCategories)
          .catch(() => setCategoriesFailed(true))
      })
      .catch(() => {
        if (loaded.current) toast.error(t('skills.loadError'))
        else setError(true)
      })
      .finally(() => setRefreshing(false))
  }, [t])

  useEffect(() => {
    load()
  }, [load])

  const importZip = async (zipBase64: string, replace: boolean) => {
    setImporting(true)
    try {
      const skill = await importPlatformSkill(replace ? { zipBase64, replace } : { zipBase64 })
      toast.success(t(replace ? 'skills.importReplaced' : 'skills.imported', { name: skill.name }))
      router.push(`/app/platform/skills/${encodeURIComponent(skill.id)}`)
    } catch (error) {
      const problems = folderProblemsOf(error)
      if (!replace && error instanceof SkillApiError && error.status === 409) {
        setReplaceZip(zipBase64)
      } else if (problems) {
        toast.error(t('skills.importInvalid'), {
          description: problems.map(({ path, message }) => (path ? `${path}: ${message}` : message)).join('\n'),
        })
      } else {
        toast.error(error instanceof SkillApiError && error.serverMessage ? error.serverMessage : t('skills.importError'))
      }
    } finally {
      setImporting(false)
    }
  }

  const pickZip = async (file: File) => {
    void importZip(bytesToBase64(await readFileBytes(file)), false)
  }

  const setPublished = async (skill: PlatformSkillItem, published: boolean) => {
    setPending((current) => [...current, skill.id])
    setSkills(
      (prev) => prev?.map((row) => (row.id === skill.id ? { ...row, published } : row)) ?? prev
    )
    try {
      await updatePlatformSkill(skill.id, { published })
      if (published) toast.success(t('skills.published', { name: skill.name }))
    } catch {
      setSkills(
        (prev) =>
          prev?.map((row) => (row.id === skill.id ? { ...row, published: !published } : row)) ??
          prev
      )
      toast.error(t('skills.saveError'))
    } finally {
      setPending((current) => current.filter((id) => id !== skill.id))
    }
  }

  const onSwitch = (skill: PlatformSkillItem, next: boolean) => {
    if (next) setConfirmPublish(skill)
    else void setPublished(skill, false)
  }

  const remove = async (skill: PlatformSkillItem) => {
    setPending((current) => [...current, skill.id])
    try {
      await deletePlatformSkill(skill.id)
      setSkills((prev) => prev?.filter((row) => row.id !== skill.id) ?? prev)
      setConfirmDelete(null)
      toast.success(t('skills.deleted', { name: skill.name }))
    } catch {
      toast.error(t('skills.deleteError'))
    } finally {
      setPending((current) => current.filter((id) => id !== skill.id))
    }
  }

  const categoryName = useCallback(
    (id: string | null): string | null =>
      id ? (categories.find((category) => category.id === id)?.name ?? null) : null,
    [categories]
  )

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const skill of skills ?? []) {
      if (skill.categoryId) counts[skill.categoryId] = (counts[skill.categoryId] ?? 0) + 1
    }
    return counts
  }, [skills])

  const newButton = (
    <Button size="sm" onClick={() => setCreateOpen(true)}>
      <Plus aria-hidden />
      {t('skills.new')}
    </Button>
  )

  const importButton = (
    <>
      <Button size="sm" variant="secondary" onClick={() => zipInput.current?.click()} loading={importing} disabled={importing}>
        <FileArchive aria-hidden />
        {t('skills.importZip')}
      </Button>
      <input
        ref={zipInput}
        type="file"
        accept=".zip,application/zip"
        className="hidden"
        data-testid="platform-skill-zip-input"
        onChange={(event) => {
          const chosen = event.target.files?.[0]
          event.target.value = ''
          if (chosen) void pickZip(chosen)
        }}
      />
    </>
  )

  const headerActions = canManage ? (
    <div className="flex flex-wrap items-center gap-2">
      {!categoriesFailed ? (
        <Button size="sm" variant="secondary" onClick={() => setCategoriesOpen(true)}>
          <Tags aria-hidden />
          {tSkills('toolbox.categories.button')}
        </Button>
      ) : null}
      {importButton}
      {newButton}
    </div>
  ) : undefined

  const publishedCount = skills?.filter((skill) => skill.published).length ?? 0

  return (
    <>
      <SectionCard
        title={t('skills.catalogTitle')}
        description={
          skills === null && !error
            ? '\u00a0'
            : skills && skills.length > 0
              ? t('skills.catalogCount', { total: skills.length, published: publishedCount })
              : undefined
        }
        action={headerActions}
        loading={skills === null && !error}
        refreshing={refreshing}
        skeletonRows={3}
        error={error}
        errorMessage={t('skills.loadError')}
        onRetry={load}
        empty={skills !== null && skills.length === 0}
        emptyIcon={Toolbox}
        emptyTitle={t('skills.empty.title')}
        emptyDescription={t('skills.empty.description')}
        emptyAction={canManage ? newButton : undefined}
        testId="platform-skill-catalog"
      >
        <Arrival>
          {!canManage ? (
            <Alert className="mb-2">
              <Lock aria-hidden />
              <AlertDescription>{t('skills.readOnly')}</AlertDescription>
            </Alert>
          ) : null}
        </Arrival>
        <ul className="flex flex-col divide-y" data-testid="platform-skill-list">
          <PresentRows>
            {(skills ?? []).map((skill) => {
              const busy = pending.includes(skill.id)
              const category = categoryName(skill.categoryId)
              return (
                <li
                  key={skill.id}
                  className="flex flex-col gap-3 py-4 first:pt-1 sm:flex-row sm:items-start sm:gap-6"
                  data-testid={`platform-skill-${skill.name}`}
                >
                  <div
                    className={cn(
                      'duration-quick min-w-0 flex-1 space-y-1 transition-opacity ease-out motion-reduce:transition-none',
                      !skill.published && 'opacity-70'
                    )}
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <Link
                        href={`/app/platform/skills/${encodeURIComponent(skill.id)}`}
                        className="text-foreground min-w-0 truncate font-mono text-sm font-medium hover:underline"
                        aria-label={t('skills.openAria', { name: skill.name })}
                      >
                        <span aria-hidden className="text-muted-foreground">
                          /
                        </span>
                        {skill.name}
                      </Link>
                      {skill.delivery === 'always' ? (
                        <Badge variant="outline" title={t('skills.page.deliveryAlwaysHint')}>
                          {t('skills.page.deliveryAlways')}
                        </Badge>
                      ) : null}
                      {/* No "unsorted" badge: one that every row carries says nothing. */}
                      {category ? <Badge variant="secondary">{category}</Badge> : null}
                    </div>
                    <p className="text-muted-foreground line-clamp-2 text-sm">{skill.description}</p>
                    {skill.fileCount !== undefined ? (
                      <p className="text-meta text-muted-foreground" data-testid="platform-skill-file-count">
                        {t('skills.fileCount', { count: skill.fileCount })}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <Switch
                      checked={skill.published}
                      disabled={busy || !canManage}
                      onCheckedChange={(next) => onSwitch(skill, next)}
                      aria-label={t('skills.publishAria', { name: skill.name })}
                    />
                    {/* The switch's state in words names a draft, so the title line needs no badge for it. */}
                    <span className="text-muted-foreground ml-2 mr-2 w-24 text-xs" aria-hidden>
                      {skill.published ? t('skills.publishLabel') : t('skills.draft')}
                    </span>
                    {canManage ? (
                      <>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="text-destructive hover:text-destructive"
                          disabled={busy}
                          onClick={() => setConfirmDelete(skill)}
                          aria-label={t('skills.deleteAria', { name: skill.name })}
                          title={t('skills.delete')}
                        >
                          <Trash2 aria-hidden />
                        </Button>
                      </>
                    ) : null}
                  </div>
                </li>
              )
            })}
          </PresentRows>
        </ul>
      </SectionCard>

      <ConfirmDialog
        open={confirmPublish !== null}
        onOpenChange={(open) => !open && setConfirmPublish(null)}
        tone="default"
        title={t('skills.publishConfirmTitle')}
        description={t('skills.publishConfirmDescription', { name: confirmPublish?.name ?? '' })}
        confirmLabel={t('skills.publishConfirm')}
        cancelLabel={t('skills.cancel')}
        onConfirm={() => {
          const skill = confirmPublish
          setConfirmPublish(null)
          if (skill) void setPublished(skill, true)
        }}
      />

      <ConfirmDialog
        open={confirmDelete !== null}
        onOpenChange={(open) => !open && setConfirmDelete(null)}
        tone="destructive"
        title={t('skills.deleteTitle')}
        description={t('skills.deleteDescription', { name: confirmDelete?.name ?? '' })}
        confirmLabel={t('skills.deleteConfirm')}
        cancelLabel={t('skills.cancel')}
        pending={confirmDelete !== null && pending.includes(confirmDelete.id)}
        onConfirm={async () => {
          if (confirmDelete) await remove(confirmDelete)
        }}
      />

      <PlatformSkillCreateDialog open={createOpen} onOpenChange={setCreateOpen} />

      <ConfirmDialog
        open={replaceZip !== null}
        onOpenChange={(open) => !open && setReplaceZip(null)}
        tone="warning"
        title={t('skills.importReplaceTitle')}
        description={t('skills.importReplaceDescription')}
        confirmLabel={t('skills.importReplaceConfirm')}
        cancelLabel={t('skills.cancel')}
        onConfirm={() => {
          const zip = replaceZip
          setReplaceZip(null)
          if (zip) void importZip(zip, true)
        }}
      />

      <SkillCategoryManager
        open={categoriesOpen}
        onOpenChange={setCategoriesOpen}
        categories={categories}
        counts={categoryCounts}
        onCreate={async (input) => createPlatformSkillCategory(input)}
        onRename={async (id, name) => updatePlatformSkillCategory(id, { name })}
        onDelete={async (id) => deletePlatformSkillCategory(id)}
        onChanged={load}
      />
    </>
  )
}
