import { contextForPage } from '@/lib/base-knowledge/context/service'
import { loadDocumentRolesPromptSection } from '@/lib/document-roles/prompt-loader'
import { profileAsTheLawShows } from '@/lib/project-intake/derivation-view'
import { withoutSettledSpellings } from '@/lib/project-intake/same-statement'
import { findProjectProfile, findProjectProfileInOrg, findProjectPromptView } from '@/lib/projects/repository'
import { projectIntakeDefinitionV1 } from './intake-definition'
import { normalizeLegacyProfile, normalizeLegacyPromptView } from './legacy-names'
import { buildProjectPromptView, cachedProjectPromptView } from './prompt-view'
import type { ProjectProfile } from './types'
import { loadUnreadableDocumentsSection } from './unreadable-section'

export async function loadProjectPromptView(
  projectId: string | undefined,
  organizationId: string | null | undefined
): Promise<string | null> {
  if (!projectId) return null

  const [view, unreadable] = await Promise.all([
    viewWithDocuments(projectId, organizationId),
    loadUnreadableDocumentsSection(projectId, organizationId),
  ])
  return [view, unreadable].filter(Boolean).join('\n\n') || null
}

/** Without the documents when they cannot be read, and then for this one call only: what lacks a part is never kept. */
async function viewWithDocuments(projectId: string, organizationId: string | null | undefined): Promise<string | null> {
  const profileView = async () => {
    const stored = await storedViewAsShown(projectId, organizationId)
    return stored ? normalizeLegacyPromptView(stored).trim() : null
  }
  try {
    return await cachedProjectPromptView(projectId, organizationId, async () => {
      const parts = await Promise.all([profileView(), loadDocumentRolesPromptSection(projectId, organizationId)])
      return parts.filter(Boolean).join('\n\n').trim() || null
    })
  } catch (error) {
    console.warn(`[prompt view] the documents of project ${projectId} were not read:`, error)
    return profileView()
  }
}

async function profileAndGate(projectId: string, organizationId: string | null | undefined) {
  if (!organizationId) return { stored: await findProjectProfile(projectId, organizationId), gate: null }
  const [{ gate }, state] = await Promise.all([
    contextForPage(organizationId, projectId),
    findProjectProfileInOrg(projectId, organizationId),
  ])
  return { stored: state?.profile ?? null, gate: gate.state }
}

async function storedViewAsShown(projectId: string, organizationId: string | null | undefined): Promise<string | null> {
  const view = await findProjectPromptView(projectId, organizationId)
  if (!view) return view
  const { stored, gate } = await profileAndGate(projectId, organizationId)
  if (!stored) return view
  const profile = normalizeLegacyProfile(stored) as ProjectProfile
  const lawful = gate === null ? profile : profileAsTheLawShows(profile, projectIntakeDefinitionV1, gate)
  const shown = withoutSettledSpellings(lawful)
  return shown === profile ? view : buildProjectPromptView(shown)
}
