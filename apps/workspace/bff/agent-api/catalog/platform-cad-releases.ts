import { cadReleaseVersionParams, cadRolloutSchema, cadWithdrawSchema } from '@/lib/cad/update-wire'
import type { AgentOperation } from '../operation'
import { mergeOperations } from '../variants'
import { MERGED_ROUTES } from './merged-routes'
import { routeNamed } from './route-named'

export const platformCadReleaseOperations = [
  {
    name: 'platform-cad-releases-get',
    domain: 'platform',
    summary: 'Read the release of the Archicad connection on offer and what the platform said of its versions',
    description:
      'The signed release the workspace offers every office (`release`: its version, commit, when it came out and its files), none while ' +
      'CAD_RELEASE_URL is unset, unreachable or its signature does not hold; and each version the platform rolled out to a share of ' +
      'computers or took back (`versions`). A version without a row goes to every computer.',
    method: 'GET',
    path: '/api/platform/cad-releases',
    load: () => import('@/app/api/platform/cad-releases/route'),
  },
  {
    name: 'platform-cad-release-rollout-set',
    domain: 'platform',
    summary: 'Offer a version of the Archicad connection to a share of the computers',
    description:
      'Offers `version` to `share` percent of the computers of every office, always the same ones for one version; 100 offers it to all, ' +
      '0 to none. An office’s own choice still holds on top. Refused for a version taken back. Audited.',
    method: 'PUT',
    path: '/api/platform/cad-releases/[version]',
    params: cadReleaseVersionParams,
    body: cadRolloutSchema,
    destructive: true,
    load: () => import('@/app/api/platform/cad-releases/[version]/route'),
  },
  {
    name: 'platform-cad-release-withdraw',
    domain: 'platform',
    summary: 'Take a version of the Archicad connection back for good',
    description:
      'The kill switch: `version` is never offered again, and every computer that runs it goes back to the version its installer brought ' +
      'at its next start. It cannot be undone; a fixed build is a new version. Give the `reason`. Audited.',
    method: 'POST',
    path: '/api/platform/cad-releases/[version]/withdraw',
    params: cadReleaseVersionParams,
    body: cadWithdrawSchema,
    destructive: true,
    load: () => import('@/app/api/platform/cad-releases/[version]/withdraw/route'),
  },
] as const satisfies readonly AgentOperation[]

const route = <const N extends (typeof platformCadReleaseOperations)[number]['name']>(name: N) =>
  routeNamed(platformCadReleaseOperations, name)

const PLATFORM_CAD_RELEASE = MERGED_ROUTES['platform-cad-release']

export const platformCadReleaseMergedOperations = [
  mergeOperations({
    name: 'platform-cad-release',
    domain: 'platform',
    summary: 'Read, roll out or take back a version of the Archicad connection',
    description:
      'The versions of the Archicad connection the workspace offers every office. By `act`: `get` (the default) reads the signed release ' +
      'on offer and the share and withdrawal the platform set for each version; `rollout` offers `version` to `share` percent of the ' +
      'computers; `withdraw` takes `version` back for good, with a `reason`.',
    discriminator: 'act',
    defaultValue: 'get',
    variants: {
      get: route(PLATFORM_CAD_RELEASE.get),
      rollout: route(PLATFORM_CAD_RELEASE.rollout),
      withdraw: route(PLATFORM_CAD_RELEASE.withdraw),
    },
  }),
] as const
