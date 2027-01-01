import type { Project } from '@/lib/db/schema/projects'

export const minutesAgo = (minutes: number): Date => new Date(Date.now() - minutes * 60_000)

const PHASES: Record<string, string> = { p1: 'Einreichplanung', p2: 'Ausführungsplanung', p3: 'Entwurf', p5: 'Einreichplanung', p7: 'Vorentwurf' }

function siteAddressProfile(id: string, address: string | null, at: Date): Project['profile'] {
  const fact = (value: string) => ({ value, confidence: 'confirmed' as const, source: 'onboarding' as const, updatedAt: at.toISOString() })
  const facts: Project['profile']['facts'] = {
    ...(address ? { site_address: fact(address) } : {}),
    ...(PHASES[id] ? { project_phase: fact(PHASES[id]) } : {}),
  }
  return { facts, goals: {}, unknowns: [], assumptions: {} }
}

export function makeProject(
  id: string,
  name: string,
  summary: string | null,
  createdMinutesAgo: number,
  address: string | null = null,
): Project {
  return {
    id,
    organizationId: 'org_1',
    name,
    createdBy: 'user_me',
    collectionName: `proj_${id}`,
    workosResourceId: null,
    profile: siteAddressProfile(id, address, minutesAgo(createdMinutesAgo)),
    profileVersion: 1,
    profilePromptView: null,
    profileDisplay: summary ? { title: name, summary, keyFacts: [], missingInfo: [] } : null,
    profileUpdatedAt: summary ? minutesAgo(createdMinutesAgo) : null,
    status: 'active',
    pausedAt: null,
    closedAt: null,
    closedBy: null,
    closedOutcome: null,
    startedOn: null,
    endedOn: null,
    deletedAt: null,
    createdAt: minutesAgo(createdMinutesAgo),
  }
}

export const PROJECTS: Project[] = [
  makeProject('p1', 'Wohnbau Seestadt Baufeld D12', 'Wohnbau · 214 Wohneinheiten · GK 5 · Wien', 40, 'Janis-Joplin-Promenade 12, 1220 Wien'),
  makeProject('p2', 'Sanierung Volksschule Grinzing', 'Bildungsbau · Bestandssanierung · Wien', 60 * 26, 'Managettagasse 1, 1190 Wien'),
  makeProject('p3', 'Bürohaus Lände 3', 'Büro- und Geschäftsgebäude · GK 5 · Wien', 60 * 50, 'Erdberger Lände 3, 1030 Wien'),
  makeProject('p4', 'Hotel Semmering — Neubau Gästetrakt', 'Beherbergung · GK 4 · Niederösterreich', 60 * 72, 'Hochstraße 267, 2680 Semmering'),
  makeProject('p5', 'Kindergarten Floridsdorf', 'Bildungsbau · GK 2 · Wien', 60 * 96),
  makeProject('p6', 'Turnsaal-Zubau BG Wien 19', null, 60 * 24 * 7),
  makeProject('p7', 'Wohnhausanlage Linz-Urfahr', 'Wohnbau · 96 Wohneinheiten · GK 5 · Oberösterreich', 60 * 24 * 14, 'Hauptstraße 40, 4040 Linz'),
  makeProject('p8', 'Betriebsgebäude Graz-Süd', 'Gewerbe- und Lagergebäude · GK 4 · Steiermark', 60 * 24 * 21, 'Puchstraße 85, 8020 Graz'),
  makeProject('p9', 'Pfarrzentrum Klosterneuburg', 'Versammlungsstätte · GK 3 · Niederösterreich', 60 * 24 * 40, 'Stiftsplatz 1, 3400 Klosterneuburg'),
]
