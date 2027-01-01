import 'server-only'

/** Whether this deployment leaves new organizations to the platform team. */
export const selfServeDisabled = (): boolean => (process.env.DISABLE_SELF_SERVE_ORGS ?? '').toLowerCase() === 'true'
