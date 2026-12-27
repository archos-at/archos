export const DECISION_PARAM = 'decision'
export const decisionsHref = (projectId: string): string => `/app/projects/${encodeURIComponent(projectId)}/files/decisions`
/** The readable address: the number decides, the folder is for whoever reads it. */
export const decisionHref = (projectId: string, { folder, number }: { folder: string | null; number: number }): string =>
  [decisionsHref(projectId), ...(folder === null ? [] : [encodeURIComponent(folder)]), number].join('/')
export const decisionIdHref = (projectId: string, decisionId: string): string => `${decisionsHref(projectId)}?${DECISION_PARAM}=${encodeURIComponent(decisionId)}`
export const DECISIONS_WAITING_PARAM = 'waiting'
export const decisionsWaitingHref = (projectId: string): string => `${decisionsHref(projectId)}?${DECISIONS_WAITING_PARAM}=me`
export const DECISIONS_UNDECIDED_PARAM = 'undecided'
export const decisionsUndecidedHref = (projectId: string): string => `${decisionsHref(projectId)}?${DECISIONS_UNDECIDED_PARAM}`
