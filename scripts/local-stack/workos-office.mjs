import fs from 'node:fs'
import path from 'node:path'

const workosId = (prefix, tag) => `${prefix}_${`01${tag}`.padEnd(26, '0')}`

export const ORG = { id: workosId('org', 'LOCALOFFICE'), name: 'Büro Testwerk' }
export const PLATFORM = { id: workosId('org', 'LOCALPLATFORM'), name: 'Platform' }
export const USERS = {
  anna: { id: workosId('user', 'LOCALANNA'), email: 'anna@testwerk.example', firstName: 'Anna', lastName: 'Erste', role: 'admin' },
  bert: { id: workosId('user', 'LOCALBERT'), email: 'bert@testwerk.example', firstName: 'Bert', lastName: 'Zweiter', role: 'admin' },
  clara: { id: workosId('user', 'LOCALCLARA'), email: 'clara@testwerk.example', firstName: 'Clara', lastName: 'Dritte', role: 'member' },
}
export const userWith = (field, value) => Object.values(USERS).find((user) => user[field] === value)

export const ORG_PERMISSIONS = [
  'org:archiv:manage', 'org:audit:view', 'org:budgets:manage', 'org:compliance:manage', 'org:downloads:view',
  'org:design-systems:manage', 'org:members:manage', 'org:models:manage', 'org:office_shelf:manage', 'org:projects:administer',
  'org:projects:create', 'org:settings:manage', 'org:skills:manage',
]
export const ROLE_PERMISSIONS = { admin: ORG_PERMISSIONS, member: ['org:projects:create'] }
export const RESOURCE_PERMISSIONS = [
  'project:chat', 'project:documents:generate', 'project:documents:write', 'project:edit', 'project:manage',
  'project:members:manage', 'project:memory:write', 'project:skills:manage', 'project:view', 'folder:read', 'folder:write',
]
/** What a colleague without office rights may do in every project: the project role `role` names, and its permissions. */
export const MEMBER_IN_PROJECTS = {
  role: 'project-editor',
  permissions: RESOURCE_PERMISSIONS.filter((slug) => !['project:manage', 'project:members:manage', 'project:skills:manage'].includes(slug)),
}

export const PROJECT_ROLES = [[USERS.anna, 'project-admin'], [USERS.clara, MEMBER_IN_PROJECTS.role]]

/** The office's feature flags, one state for every person and process, kept in `<stack>/flags.json`. */
export function officeFlags({ uiDir, stackDir }) {
  const registry = fs.readFileSync(path.join(uiDir, 'bff/authz/feature-flags.ts'), 'utf8')
  const kinds = new Map([...registry.matchAll(/^\s*'?([a-z0-9-]+)'?: '(entitlement|rollout)',$/gm)].map(([, slug, kind]) => [slug, kind]))
  const usual = [...kinds].filter(([slug, kind]) => kind === 'rollout' || slug === 'runtime-model-config').map(([slug]) => slug)
  const file = path.join(stackDir, 'flags.json')

  const on = () => (fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')).filter((slug) => kinds.has(slug)) : usual)
  const keep = (slugs) => {
    const part = `${file}.${process.pid}.part`
    fs.writeFileSync(part, JSON.stringify([...kinds.keys()].filter((slug) => slugs.has(slug))))
    fs.renameSync(part, file)
  }
  const known = (slug) => {
    if (!kinds.has(slug)) throw new Error(`no feature flag "${slug}" in bff/authz/feature-flags.ts`)
    return slug
  }
  const sets = { all: () => [...kinds.keys()], default: () => usual, none: () => [] }

  return {
    kinds,
    on,
    /** `all`, `default` and `none` replace the set; `+slug` and `-slug` change it; in the order given. */
    change(words) {
      const next = words.reduce((slugs, word) => {
        if (word in sets) return new Set(sets[word]())
        const slug = known(word.replace(/^[+-]/, ''))
        if (word.startsWith('+')) slugs.add(slug)
        else if (word.startsWith('-')) slugs.delete(slug)
        else throw new Error(`"${word}" is no change; write all, default, none, +${slug} or -${slug}`)
        return slugs
      }, new Set(on()))
      keep(next)
    },
  }
}
