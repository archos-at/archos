'use client'

import type { JSX } from 'react'
import { useEffect, useState } from 'react'
import { Building2, FolderKanban, Plus, User } from 'lucide-react'
import { ProjectSectionActions } from '@/components/shell/project-section-frame'
import { ActionMenu, type ActionMenuEntry } from '@/components/ui/action-menu'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/i18n'
import { skillsCopy } from '@/i18n/namespaces/skills'
import {
  listSkillCategories,
  type SkillCategoryListItem,
  type SkillListItem,
  type SkillScope,
} from '@/adapters/api/skills-client'
import { SkillEditorDialog } from './skill-editor-dialog'
import { SkillToolbox } from './skill-toolbox'

interface SkillsPanelProps {
  canManageOrgSkills: boolean
  projectId?: string
  canManageProjectSkills?: boolean
}

type Holder = { scope: SkillScope; projectId?: string }

export function SkillsPanel({
  canManageOrgSkills,
  projectId,
  canManageProjectSkills = false,
}: SkillsPanelProps): JSX.Element {
  const t = useTranslations(skillsCopy)
  const [editorOpen, setEditorOpen] = useState(false)
  const [editSkill, setEditSkill] = useState<SkillListItem | null>(null)
  const [holder, setHolder] = useState<Holder>({ scope: 'user' })
  const [editorKey, setEditorKey] = useState(0)
  const [reloadKey, setReloadKey] = useState(0)
  const [categories, setCategories] = useState<SkillCategoryListItem[]>([])
  const [categoryRefreshKey, setShelfRefreshKey] = useState(0)

  useEffect(() => {
    let cancelled = false
    listSkillCategories()
      .then((shelves) => {
        if (!cancelled) setCategories(shelves)
      })
      .catch(() => {
        // The picker degrades to unsorted-only; the toolbox list is the
      })
    return () => {
      cancelled = true
    }
  }, [categoryRefreshKey])

  const openSkillEditor = (skill: SkillListItem | null, next: Holder = { scope: 'user' }) => {
    setEditSkill(skill)
    setHolder(next)
    setEditorKey((key) => key + 1)
    setEditorOpen(true)
  }

  const refreshAfterSave = () => {
    setEditorOpen(false)
    setReloadKey((key) => key + 1)
    setShelfRefreshKey((key) => key + 1)
  }

  const holders: { holder: Holder; label: string; icon: typeof User }[] = [
    { holder: { scope: 'user' }, label: t('toolbox.newFor.user'), icon: User },
    ...(canManageOrgSkills
      ? [{ holder: { scope: 'organization' } as Holder, label: t('toolbox.newFor.organization'), icon: Building2 }]
      : []),
    ...(projectId && canManageProjectSkills
      ? [{ holder: { scope: 'project', projectId } as Holder, label: t('toolbox.newFor.project'), icon: FolderKanban }]
      : []),
  ]
  const entries: ActionMenuEntry[] = holders.map(({ holder: next, label, icon }) => ({
    type: 'item',
    id: next.scope,
    label,
    icon,
    testId: `new-skill-${next.scope}`,
    onSelect: () => openSkillEditor(null, next),
  }))
  const newSkillButton = (
    <Button size="sm" className="shrink-0" data-testid="new-skill">
      <Plus className="size-4" aria-hidden />
      {t('toolbox.newSkill')}
    </Button>
  )
  const actions =
    holders.length === 1 ? (
      <Button size="sm" className="shrink-0" data-testid="new-skill" onClick={() => openSkillEditor(null)}>
        <Plus className="size-4" aria-hidden />
        {t('toolbox.newSkill')}
      </Button>
    ) : (
      <ActionMenu mode="dropdown" trigger={newSkillButton} entries={entries} />
    )

  return (
    <div
      className={projectId ? 'listing-container px-4 pb-10 pt-6 md:px-8' : undefined}
      /* in a project: the section's content container, the header's left edge */
    >
      {projectId ? (
        <ProjectSectionActions>{actions}</ProjectSectionActions>
      ) : (
        <div className="mb-6 flex justify-end">{actions}</div>
      )}
      {projectId && <p className="text-muted-foreground mb-6 max-w-prose text-sm">{t('projectSubtitle')}</p>}
      <SkillToolbox
        canManage={canManageOrgSkills}
        projectId={projectId}
        onEdit={(skill) => openSkillEditor(skill)}
        reloadKey={reloadKey}
        onCategoriesChanged={() => setShelfRefreshKey((key) => key + 1)}
      />
      <SkillEditorDialog
        key={editorKey}
        open={editorOpen}
        onOpenChange={setEditorOpen}
        skill={editSkill}
        holder={editSkill ? undefined : holder}
        categories={categories}
        onSaved={refreshAfterSave}
      />
    </div>
  )
}
