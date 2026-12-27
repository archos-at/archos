export const OWN_CONNECTORS_PAGE = '/app/profile/connectors'
export const OFFICE_CONNECTORS_PAGE = '/app/organization/connectors'

export const ownConnectorHref = (id: string): string => `${OWN_CONNECTORS_PAGE}?connector=${encodeURIComponent(id)}`
