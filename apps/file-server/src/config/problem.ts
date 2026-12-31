/** Everything a person may have to read and act on. The words for each are in `problem-words.ts`. */
export type ProblemKind =
  | 'no_rights'
  | 'not_allowed'
  | 'config_broken'
  | 'data_folder_open'
  | 'not_a_folder'
  | 'folder_missing'
  | 'folder_closed'
  | 'volume_closed'
  | 'drive_missing'
  | 'share_closed'
  | 'folders_overlap'
  | 'folder_name'
  | 'folder_unknown'
  | 'name_taken'
  | 'too_many_folders'
  | 'no_folder'
  | 'hidden_name'
  | 'not_hidden'
  | 'shared_and_hidden'
  | 'address'
  | 'code'
  | 'code_tries'
  | 'code_missing'
  | 'unreachable'
  | 'certificate'
  | 'proxy'
  | 'not_workspace'
  | 'workspace_busy'
  | 'outdated'
  | 'not_connected'
  | 'already_running'
  | 'usage'
  | 'internal'
  | 'no_service_manager'
  | 'service_refused'
  | 'service_account'
  | 'service_shut_out'
  | 'not_started'
  | 'not_installable'
  | 'another_service'
  | 'closed'
  | 'update_untrusted'
  | 'update_failed'

export class Problem extends Error {
  readonly kind: ProblemKind
  readonly details: Record<string, string>

  constructor(kind: ProblemKind, details: Record<string, string> = {}, cause?: unknown) {
    super(kind, { cause })
    this.name = 'Problem'
    this.kind = kind
    this.details = details
  }
}

/** Whatever was thrown, as something a person can be told. */
export const asProblem = (error: unknown): Problem =>
  error instanceof Problem ? error : new Problem('internal', { reason: String((error as NodeJS.ErrnoException)?.code ?? (error as Error)?.name ?? 'unknown') }, error)
