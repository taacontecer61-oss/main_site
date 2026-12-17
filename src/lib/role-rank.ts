import { ROLE_SLUGS } from './permissions.js'

export const ROLE_RANK: Record<string, number> = {
  [ROLE_SLUGS.SUPERADMIN]: 100,
  [ROLE_SLUGS.ADMIN]: 80,
  [ROLE_SLUGS.EDITORIAL_DIRECTOR]: 60,
  [ROLE_SLUGS.EDITOR]: 40,
  [ROLE_SLUGS.JOURNALIST]: 30,
  [ROLE_SLUGS.MEDIA_MANAGER]: 20,
  [ROLE_SLUGS.COLLABORATOR]: 10,
}

export function rankOfRoles(roles: string[]) {
  return roles.reduce((max, slug) => Math.max(max, ROLE_RANK[slug] ?? 0), 0)
}

export function actorIsSuperadmin(roles: string[]) {
  return roles.includes(ROLE_SLUGS.SUPERADMIN)
}
