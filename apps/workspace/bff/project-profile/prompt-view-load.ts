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

  const build = async (): Promise<string | null> => {
    const [stored, documents] = await Promise.all([
      storedViewAsShown(projectId, organizationId),
      loadDocumentRolesPromptSection(projectId, organizationId),
    ])
    const combined = [stored ? normalizeLegacyPromptView(stored).trim() : null, documents]
      .filter(Boolean)
      .join('\n\n')
      .trim()
    return combined || null
  }

  const [view, unreadable] = await Promise.all([
    cachedProjectPromptView(projectId, organizationId, build),
    loadUnreadableDocumentsSection(projectId, organizationId),
  ])
  return [view, unreadable].filter(Boolean).join('\n\n') || null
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
