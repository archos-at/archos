'use client'

import type { JSX } from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { AlertCircle, Download, FileArchive, Lock, RotateCw, Save } from 'lucide-react'
import { toast } from 'sonner'
import { Arrival } from '@/components/motion/height-arrival'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { LoadError } from '@/components/ui/load-error'
import { PageHeader } from '@/components/ui/page-header'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useLeaveGuard } from '@/components/ui/use-leave-guard'
import { SectionCard } from '@/features/platform/components/section-card'
import { usePlatformCan } from '@/features/platform/platform-access'
import { useTranslations } from '@/i18n'
import { platformCopy } from '@/i18n/namespaces/platform'
import { PLATFORM_PERMISSIONS } from '@/lib/authz/permissions'
import {
  SkillApiError,
  folderProblemsOf,
  getPlatformSkill,
  isStaleRevision,
  listPlatformSkillCategories,
  platformSkillExportHref,
  putPlatformSkillFiles,
  updatePlatformSkill,
  type PlatformSkillDelivery,
  type PlatformSkillFolderProblem,
  type PlatformSkillItem,
  type SkillCategoryListItem,
} from '@/adapters/api/skills-client'
import { SkillFileEditor, SkillFileProblems } from './skill-file-editor'
import { SkillFolderTree } from './skill-folder-tree'
import { SkillPathDialog, type PathDialogState } from './skill-path-dialog'
import {
  SKILL_MD,
  buildTree,
  draftFileFromBytes,
  draftFromServer,
  draftFromZip,
  isDirty,
  problemsByPath,
  readFileBytes,
  savePayload,
  sortFiles,
  type DraftFile,
} from './skill-folder'

type Meta = Pick<PlatformSkillItem, 'name' | 'published' | 'delivery' | 'categoryId'> & { revision: string }

type Load = { state: 'loading' } | { state: 'error'; notFound: boolean } | { state: 'ready' }

const NO_CATEGORY = '__none__'

export function PlatformSkillPage({ skillId }: { skillId: string }): JSX.Element {
  const t = useTranslations(platformCopy)
  const canEdit = usePlatformCan(PLATFORM_PERMISSIONS.settingsManage)
  const [load, setLoad] = useState<Load>({ state: 'loading' })
  const [meta, setMeta] = useState<Meta | null>(null)
  const [saved, setSaved] = useState<DraftFile[]>([])
  const [draft, setDraft] = useState<DraftFile[]>([])
  const [selected, setSelected] = useState(SKILL_MD)
  const [categories, setCategories] = useState<SkillCategoryListItem[]>([])
  const [categoriesFailed, setCategoriesFailed] = useState(false)
  const [problems, setProblems] = useState<PlatformSkillFolderProblem[] | null>(null)
  const [stale, setStale] = useState(false)
  const [saving, setSaving] = useState(false)
  const [metaBusy, setMetaBusy] = useState(false)
  const [pathDialog, setPathDialog] = useState<PathDialogState | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [confirmPublish, setConfirmPublish] = useState(false)
  const [confirmAlways, setConfirmAlways] = useState(false)
  const [stagedZip, setStagedZip] = useState<DraftFile[] | null>(null)
  const zipInput = useRef<HTMLInputElement>(null)

  const dirty = isDirty(saved, draft)
  const leaveGuard = useLeaveGuard(dirty)

  const loadCategories = useCallback(async () => {
    try {
      setCategories(await listPlatformSkillCategories())
      setCategoriesFailed(false)
    } catch {
      setCategoriesFailed(true)
    }
  }, [])

  const reload = useCallback(() => {
    setLoad({ state: 'loading' })
    setProblems(null)
    setStale(false)
    getPlatformSkill(skillId)
      .then((skill) => {
        const files = draftFromServer(skill.files)
        setMeta({
          name: skill.name,
          published: skill.published,
          delivery: skill.delivery,
          categoryId: skill.categoryId,
          revision: skill.revision,
        })
        setSaved(files)
        setDraft(files)
        setSelected(SKILL_MD)
        setLoad({ state: 'ready' })
      })
      .catch((error: unknown) =>
        setLoad({ state: 'error', notFound: error instanceof SkillApiError && error.status === 404 })
      )
    void loadCategories()
  }, [skillId, loadCategories])

  useEffect(() => {
    reload()
  }, [reload])

  const paths = useMemo(() => draft.map(({ path }) => path), [draft])
  const tree = useMemo(() => buildTree(paths), [paths])
  const byPath = useMemo(() => problemsByPath(problems ?? []), [problems])
  const folderWide = (problems ?? []).filter(({ path }) => !paths.includes(path))
  const current = draft.find(({ path }) => path === selected) ?? draft[0]

  const replaceFile = (path: string, next: DraftFile) =>
    setDraft((files) => sortFiles(files.map((file) => (file.path === path ? next : file))))

  const save = async () => {
    if (!meta) return
    setSaving(true)
    try {
      const skill = await putPlatformSkillFiles(skillId, savePayload(meta.revision, draft))
      setSaved(draft)
      setMeta((prev) => (prev ? { ...prev, name: skill.name, revision: skill.revision ?? prev.revision } : prev))
      setProblems(null)
      toast.success(t('skills.page.saved'))
    } catch (error) {
      const found = folderProblemsOf(error)
      if (isStaleRevision(error)) setStale(true)
      else if (found) setProblems(found)
      else toast.error(error instanceof SkillApiError && error.serverMessage ? error.serverMessage : t('skills.saveError'))
    } finally {
      setSaving(false)
    }
  }

  const patchMeta = async (patch: Partial<Pick<Meta, 'published' | 'delivery' | 'categoryId'>>) => {
    setMetaBusy(true)
    try {
      const skill = await updatePlatformSkill(skillId, patch)
      setMeta((prev) =>
        prev ? { ...prev, published: skill.published, delivery: skill.delivery, categoryId: skill.categoryId } : prev
      )
      if (patch.published && meta) toast.success(t('skills.published', { name: meta.name }))
    } catch (error) {
      toast.error(error instanceof SkillApiError && error.serverMessage ? error.serverMessage : t('skills.page.metaError'))
    } finally {
      setMetaBusy(false)
    }
  }

  const stageZip = async (file: File) => {
    let files: DraftFile[]
    try {
      files = draftFromZip(await readFileBytes(file))
    } catch {
      toast.error(t('skills.page.zipUnreadable'))
      return
    }
    if (files.length === 0) {
      toast.error(t('skills.page.zipUnreadable'))
      return
    }
    if (dirty) setStagedZip(files)
    else applyZip(files)
  }

  const applyZip = (files: DraftFile[]) => {
    setDraft(files)
    setSelected(SKILL_MD)
    setProblems(null)
    toast.info(t('skills.page.zipStaged', { count: files.length }))
  }

  const crumb = (
    <Link href="/app/platform/skills" className="hover:underline">
      {t('sections.skills.title')}
    </Link>
  )

  if (load.state !== 'ready' || !meta || !current) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader crumb={crumb} title={t('skills.page.loadingTitle')} />
        <SectionCard
          loading={load.state === 'loading'}
          error={load.state === 'error'}
          errorMessage={load.state === 'error' && load.notFound ? t('skills.page.notFound') : t('skills.page.loadError')}
          onRetry={reload}
        />
      </div>
    )
  }

  const actions = (
    <div className="flex flex-wrap items-center gap-2">
      {dirty ? (
        <span className="arrives text-meta text-muted-foreground" data-testid="skill-unsaved">
          {t('skills.page.unsaved')}
        </span>
      ) : null}
      {canEdit ? (
        <>
          <Button size="sm" variant="secondary" onClick={() => zipInput.current?.click()} data-testid="platform-skill-zip-import">
            <FileArchive aria-hidden />
            {t('skills.page.importZip')}
          </Button>
          <input
            ref={zipInput}
            type="file"
            accept=".zip,application/zip"
            className="hidden"
            data-testid="skill-zip-input"
            onChange={(event) => {
              const chosen = event.target.files?.[0]
              event.target.value = ''
              if (chosen) void stageZip(chosen)
            }}
          />
        </>
      ) : null}
      <Button size="sm" variant="secondary" asChild data-testid="platform-skill-zip-export">
        <a href={platformSkillExportHref(skillId)} download title={t('skills.page.exportHint')}>
          <Download aria-hidden />
          {t('skills.page.exportZip')}
        </a>
      </Button>
      {canEdit ? (
        <Button size="sm" data-testid="platform-skill-save" onClick={() => void save()} disabled={!dirty || saving || stale} loading={saving}>
          <Save aria-hidden />
          {t('skills.page.save')}
        </Button>
      ) : null}
    </div>
  )

  return (
    <div className="flex flex-col gap-6" data-testid="platform-skill-page">
      <PageHeader crumb={crumb} title={<span className="font-mono">{meta.name}</span>} action={actions} />

      <Arrival>
        {!canEdit ? (
          <Alert>
            <Lock aria-hidden />
            <AlertDescription>{t('skills.page.readOnly')}</AlertDescription>
          </Alert>
        ) : null}
      </Arrival>

      <section className="bg-sheet shadow-sm grid gap-6 rounded-lg p-4 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto]">
        <div className="flex min-w-0 flex-col gap-2">
          <span className="text-meta text-muted-foreground font-medium" id="skill-delivery-label">
            {t('skills.page.deliveryLabel')}
          </span>
          <ToggleGroup
            type="single"
            size="sm"
            segmented
            value={meta.delivery}
            disabled={!canEdit || metaBusy}
            aria-labelledby="skill-delivery-label"
            onValueChange={(next: string) => {
              if (next === 'always') setConfirmAlways(true)
              else if (next === 'offer') void patchMeta({ delivery: 'offer' as PlatformSkillDelivery })
            }}
            className="w-fit"
          >
            <ToggleGroupItem value="offer">{t('skills.page.deliveryOffer')}</ToggleGroupItem>
            <ToggleGroupItem value="always">{t('skills.page.deliveryAlways')}</ToggleGroupItem>
          </ToggleGroup>
          <p className="text-meta text-muted-foreground" data-testid="skill-delivery-hint">
            {t(meta.delivery === 'always' ? 'skills.page.deliveryAlwaysHint' : 'skills.page.deliveryOfferHint')}
          </p>
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <label className="text-meta text-muted-foreground font-medium" htmlFor="skill-category">
            {t('skills.page.categoryLabel')}
          </label>
          {categoriesFailed ? (
            <LoadError title={t('skills.page.categoriesError')} onRetry={loadCategories} />
          ) : (
            <Select
              value={meta.categoryId ?? NO_CATEGORY}
              disabled={!canEdit || metaBusy}
              onValueChange={(next) => void patchMeta({ categoryId: next === NO_CATEGORY ? null : next })}
            >
              <SelectTrigger id="skill-category" className="w-full max-w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_CATEGORY}>{t('skills.page.noCategory')}</SelectItem>
                {categories.map((category) => (
                  <SelectItem key={category.id} value={category.id}>
                    {category.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <span className="text-meta text-muted-foreground font-medium">{t('skills.publishLabel')}</span>
          <div className="flex h-8 items-center gap-2">
            <Switch
              checked={meta.published}
              disabled={!canEdit || metaBusy}
              aria-label={t('skills.publishAria', { name: meta.name })}
              onCheckedChange={(next) => (next ? setConfirmPublish(true) : void patchMeta({ published: false }))}
            />
            <span className="text-name">
              {meta.published ? t('skills.publishLabel') : t('skills.draft')}
            </span>
          </div>
        </div>
      </section>

      <Arrival>
        {stale ? (
          <Alert variant="destructive" data-testid="skill-stale">
            <AlertCircle aria-hidden />
            <AlertTitle>{t('skills.page.staleTitle')}</AlertTitle>
            <AlertDescription className="flex flex-col items-start gap-3">
              {t('skills.page.staleDescription')}
              <Button size="sm" variant="secondary" onClick={reload} data-testid="platform-skill-reload">
                <RotateCw aria-hidden />
                {t('skills.page.reload')}
              </Button>
            </AlertDescription>
          </Alert>
        ) : null}
      </Arrival>

      <Arrival>
        {problems ? (
          <p className="text-name text-error" role="alert" data-testid="skill-invalid">
            {t('skills.page.invalid', { count: problems.length })}
          </p>
        ) : null}
      </Arrival>
      <Arrival>
        {folderWide.length > 0 ? (
          <SkillFileProblems
            problems={folderWide.map(({ path, message }) => (path ? `${path}: ${message}` : message))}
            testId="skill-folder-problems"
          />
        ) : null}
      </Arrival>

      <div className="flex flex-col gap-6 md:flex-row md:items-start">
        <aside className="bg-sheet shadow-sm flex flex-col gap-2 rounded-lg p-2 md:w-64 md:shrink-0">
          <div className="flex items-center justify-between px-1 pt-1">
            <span className="text-meta text-muted-foreground font-medium">{t('skills.page.files')}</span>
            {canEdit ? (
              <Button
                size="sm"
                variant="ghost"
                data-testid="platform-skill-file-add"
                onClick={() => setPathDialog({ mode: 'add', initial: 'references/' })}
              >
                {t('skills.page.addFile')}
              </Button>
            ) : null}
          </div>
          <SkillFolderTree
            nodes={tree}
            selected={current.path}
            problemPaths={new Set(byPath.keys())}
            canEdit={canEdit}
            onSelect={setSelected}
            onAdd={(folder) => setPathDialog({ mode: 'add', initial: folder })}
            onRename={(path) => setPathDialog({ mode: 'rename', initial: path })}
            onDelete={setConfirmDelete}
          />
        </aside>
        <SkillFileEditor
          key={current.path}
          file={current}
          problems={byPath.get(current.path) ?? []}
          canEdit={canEdit}
          onText={(text) => replaceFile(current.path, { path: current.path, kind: 'text', text })}
          onReplace={(bytes) => replaceFile(current.path, draftFileFromBytes(current.path, bytes))}
        />
      </div>

      <SkillPathDialog
        state={pathDialog}
        taken={paths}
        onClose={() => setPathDialog(null)}
        onSubmit={(path, upload) => {
          if (pathDialog?.mode === 'rename') {
            const from = pathDialog.initial
            setDraft((files) => sortFiles(files.map((file) => (file.path === from ? { ...file, path } : file))))
          } else {
            const added = upload ? draftFileFromBytes(path, upload) : { path, kind: 'text' as const, text: '' }
            setDraft((files) => sortFiles([...files, added]))
          }
          setSelected(path)
          setPathDialog(null)
        }}
      />

      <ConfirmDialog
        open={confirmDelete !== null}
        onOpenChange={(open) => !open && setConfirmDelete(null)}
        tone="destructive"
        title={t('skills.page.deleteFileTitle', { path: confirmDelete ?? '' })}
        description={t('skills.page.deleteFileDescription')}
        confirmLabel={t('skills.page.deleteFile')}
        cancelLabel={t('skills.cancel')}
        onConfirm={() => {
          const path = confirmDelete
          setConfirmDelete(null)
          setDraft((files) => files.filter((file) => file.path !== path))
          if (path === selected) setSelected(SKILL_MD)
        }}
      />

      <ConfirmDialog
        open={confirmPublish}
        onOpenChange={setConfirmPublish}
        tone="default"
        title={t('skills.publishConfirmTitle')}
        description={t('skills.publishConfirmDescription', { name: meta.name })}
        confirmLabel={t('skills.publishConfirm')}
        cancelLabel={t('skills.cancel')}
        onConfirm={() => {
          setConfirmPublish(false)
          void patchMeta({ published: true })
        }}
      />

      <ConfirmDialog
        open={confirmAlways}
        onOpenChange={setConfirmAlways}
        tone="warning"
        title={t('skills.page.alwaysConfirmTitle')}
        description={t('skills.page.alwaysConfirmDescription', { name: meta.name })}
        confirmLabel={t('skills.page.alwaysConfirm')}
        cancelLabel={t('skills.cancel')}
        onConfirm={() => {
          setConfirmAlways(false)
          void patchMeta({ delivery: 'always' })
        }}
      />

      <ConfirmDialog
        open={stagedZip !== null}
        onOpenChange={(open) => !open && setStagedZip(null)}
        tone="warning"
        title={t('skills.page.zipOverUnsavedTitle')}
        description={t('skills.page.zipOverUnsavedDescription')}
        confirmLabel={t('skills.page.zipOverUnsavedConfirm')}
        cancelLabel={t('skills.cancel')}
        onConfirm={() => {
          const files = stagedZip
          setStagedZip(null)
          if (files) applyZip(files)
        }}
      />

      {leaveGuard}
    </div>
  )
}
