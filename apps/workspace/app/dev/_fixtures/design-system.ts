import brandDesign from '@/shared/document-design/default/design.json'
import brandManifest from '@/shared/document-design/default/manifest.json'
import { ratio, TEXT_CONTRAST } from '@/shared/document-design/compiler/color.mjs'
import type { DesignJson, DesignSystemDetail } from '@/adapters/api/design-systems-client'

const SYSTEM_ID = '7c1d6f0e-4b52-4c1e-9a0b-3f5e2d8a1c44'

const README = `# Erscheinungsbild Büro Berger

- \`accent\` markiert einen Befund, nie eine Überschrift.
- Der Büroname steht im Kopf, nie ein Logo von uns.
- Eine Grafik pro Seite; Zahlen rechtsbündig mit Einheit.
`

let stored: { design: DesignJson; readme: string } = {
  design: { ...(structuredClone(brandDesign) as unknown as DesignJson), name: 'Büro Berger' },
  readme: README,
}

const detail = (): DesignSystemDetail => ({
  id: SYSTEM_ID,
  name: stored.design.name,
  scope: 'project',
  revision: 'f'.repeat(64),
  design: structuredClone(stored.design),
  readme: stored.readme,
  manifest: { fonts: brandManifest.fonts },
  files: [],
})

/** The compiler's contrast check, worded as the compiler words it, so the preview shows a refusal at its slot. */
function contrastProblems(design: DesignJson): string[] {
  const color = design.color as Record<string, { value: string }>
  const problems: string[] = []
  for (const slot of ['text', 'ink', 'muted', 'faint']) {
    for (const ground of ['paper', 'band']) {
      const [fore, back] = [color[slot].value, color[ground].value]
      if (ratio(fore, back) < TEXT_CONTRAST) {
        problems.push(`color.${slot} ${fore} reaches ${ratio(fore, back)}:1 against ${ground} ${back}; text needs ${TEXT_CONTRAST}:1`)
      }
    }
  }
  return problems
}

/** Answers the design-system routes for `/dev/settings/design`; null for any other request. */
export async function answerDesignSystem(projectId: string, url: string, init?: RequestInit): Promise<Response | null> {
  const method = init?.method ?? 'GET'
  if (method === 'GET' && url === `/api/design-systems/resolved?projectId=${projectId}`) {
    return Response.json({ designSystem: { id: SYSTEM_ID, name: stored.design.name, scope: 'project', revision: 'f'.repeat(64), projectId } })
  }
  if (method === 'GET' && url === `/api/design-systems/${SYSTEM_ID}`) return Response.json({ designSystem: detail() })
  if (method === 'PATCH' && url === `/api/design-systems/${SYSTEM_ID}`) {
    const next = JSON.parse(String(init?.body)) as { design: DesignJson; readme: string }
    const problems = contrastProblems(next.design)
    if (problems.length > 0) {
      return Response.json({ error: 'The compiler refuses this design system; nothing was saved.', code: 'UNPROCESSABLE', details: { problems } }, { status: 422 })
    }
    stored = next
    return Response.json({ designSystem: { ...detail(), projectId, unusedFiles: [] } })
  }
  if (method === 'POST' && url === `/api/design-systems/${SYSTEM_ID}/preview`) {
    return Response.json({ error: 'No code runner behind the dev preview.', code: 'SERVICE_UNAVAILABLE' }, { status: 503 })
  }
  return null
}
