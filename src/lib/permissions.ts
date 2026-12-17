/** Catálogo estável de permissões — seed e checagens de rota usam estes slugs. */
export const PERMISSIONS = {
  ARTICLES_READ: 'articles.read',
  ARTICLES_CREATE: 'articles.create',
  ARTICLES_EDIT_OWN: 'articles.edit_own',
  ARTICLES_EDIT_ANY: 'articles.edit_any',
  ARTICLES_SUBMIT: 'articles.submit',
  ARTICLES_APPROVE: 'articles.approve',
  ARTICLES_PUBLISH: 'articles.publish',
  ARTICLES_PUBLISH_DIRECT: 'articles.publish_direct',
  ARTICLES_SCHEDULE: 'articles.schedule',
  CATEGORIES_MANAGE: 'categories.manage',
  TAGS_MANAGE: 'tags.manage',
  AUTHORS_MANAGE: 'authors.manage',
  MEDIA_UPLOAD: 'media.upload',
  MEDIA_DELETE: 'media.delete',
  USERS_MANAGE: 'users.manage',
  AUDIT_READ: 'audit.read',
  SETTINGS_MANAGE: 'settings.manage',
  DASHBOARD_READ: 'dashboard.read',
  REPORTS_READ: 'reports.read',
  OPINIONS_READ: 'opinions.read',
  OPINIONS_MANAGE: 'opinions.manage',
  ADS_READ: 'ads.read',
  ADS_MANAGE: 'ads.manage',
} as const

export type PermissionSlug = (typeof PERMISSIONS)[keyof typeof PERMISSIONS]

export const PERMISSION_DESCRIPTIONS: Record<PermissionSlug, string> = {
  [PERMISSIONS.ARTICLES_READ]: 'Consultar artigos no painel',
  [PERMISSIONS.ARTICLES_CREATE]: 'Criar artigos',
  [PERMISSIONS.ARTICLES_EDIT_OWN]: 'Editar artigos próprios',
  [PERMISSIONS.ARTICLES_EDIT_ANY]: 'Editar artigos de outros autores',
  [PERMISSIONS.ARTICLES_SUBMIT]: 'Submeter artigos para revisão',
  [PERMISSIONS.ARTICLES_APPROVE]: 'Aprovar ou devolver artigos',
  [PERMISSIONS.ARTICLES_PUBLISH]: 'Publicar artigos',
  [PERMISSIONS.ARTICLES_PUBLISH_DIRECT]: 'Publicar artigos sem aprovação editorial',
  [PERMISSIONS.ARTICLES_SCHEDULE]: 'Agendar publicações',
  [PERMISSIONS.CATEGORIES_MANAGE]: 'Gerir categorias',
  [PERMISSIONS.TAGS_MANAGE]: 'Gerir etiquetas',
  [PERMISSIONS.AUTHORS_MANAGE]: 'Legado. A autoria das notícias usa as contas de utilizador.',
  [PERMISSIONS.MEDIA_UPLOAD]: 'Carregar ficheiros multimédia',
  [PERMISSIONS.MEDIA_DELETE]: 'Eliminar ficheiros multimédia',
  [PERMISSIONS.USERS_MANAGE]: 'Gerir utilizadores e funções',
  [PERMISSIONS.AUDIT_READ]: 'Consultar registos de auditoria',
  [PERMISSIONS.SETTINGS_MANAGE]: 'Alterar definições editoriais',
  [PERMISSIONS.DASHBOARD_READ]: 'Consultar o dashboard editorial',
  [PERMISSIONS.REPORTS_READ]: 'Consultar relatórios e métricas',
  [PERMISSIONS.OPINIONS_READ]: 'Consultar opiniões enviadas pelo público',
  [PERMISSIONS.OPINIONS_MANAGE]: 'Gerir e arquivar opiniões do público',
  [PERMISSIONS.ADS_READ]: 'Consultar campanhas, espaços e métricas de publicidade',
  [PERMISSIONS.ADS_MANAGE]: 'Criar, editar, activar, pausar e remover campanhas publicitárias',
}

export const ROLE_SLUGS = {
  SUPERADMIN: 'superadmin',
  ADMIN: 'admin',
  EDITORIAL_DIRECTOR: 'editorial_director',
  EDITOR: 'editor',
  JOURNALIST: 'journalist',
  MEDIA_MANAGER: 'media_manager',
  COLLABORATOR: 'collaborator',
} as const

const ALL = Object.values(PERMISSIONS)

const JOURNALIST: PermissionSlug[] = [
  PERMISSIONS.DASHBOARD_READ,
  PERMISSIONS.ARTICLES_READ,
  PERMISSIONS.ARTICLES_CREATE,
  PERMISSIONS.ARTICLES_EDIT_OWN,
  PERMISSIONS.ARTICLES_SUBMIT,
  PERMISSIONS.MEDIA_UPLOAD,
  PERMISSIONS.OPINIONS_READ,
]

const EDITOR: PermissionSlug[] = [
  ...JOURNALIST,
  PERMISSIONS.ARTICLES_EDIT_ANY,
  PERMISSIONS.ARTICLES_APPROVE,
  PERMISSIONS.CATEGORIES_MANAGE,
  PERMISSIONS.TAGS_MANAGE,
  PERMISSIONS.AUTHORS_MANAGE,
  PERMISSIONS.OPINIONS_MANAGE,
]

const EDITORIAL_DIRECTOR: PermissionSlug[] = [
  ...EDITOR,
  PERMISSIONS.ARTICLES_PUBLISH,
  PERMISSIONS.ARTICLES_SCHEDULE,
  PERMISSIONS.MEDIA_DELETE,
  PERMISSIONS.AUDIT_READ,
  PERMISSIONS.REPORTS_READ,
  PERMISSIONS.ADS_READ,
]

const MEDIA_MANAGER: PermissionSlug[] = [
  PERMISSIONS.DASHBOARD_READ,
  PERMISSIONS.MEDIA_UPLOAD,
  PERMISSIONS.MEDIA_DELETE,
]

/** Acesso limitado: ler artigos, carregar multimédia e ver dashboard. */
const COLLABORATOR: PermissionSlug[] = [
  PERMISSIONS.DASHBOARD_READ,
  PERMISSIONS.ARTICLES_READ,
  PERMISSIONS.MEDIA_UPLOAD,
]

const ADMIN: PermissionSlug[] = ALL

/** Privilégios que administrador e superadministrador podem atribuir a outras contas. */
export const GRANTABLE_PERMISSIONS: {
  slug: PermissionSlug
  title: string
  description: string
}[] = [
  {
    slug: PERMISSIONS.ARTICLES_PUBLISH_DIRECT,
    title: 'Publicar sem aprovação',
    description: 'Publica a partir do rascunho, sem passar pela revisão editorial.',
  },
  {
    slug: PERMISSIONS.ARTICLES_PUBLISH,
    title: 'Publicar após aprovação',
    description: 'Publica artigos que já foram aprovados ou agendados.',
  },
  {
    slug: PERMISSIONS.ARTICLES_APPROVE,
    title: 'Aprovar ou devolver',
    description: 'Revê artigos submetidos e pode aprová-los, devolvê-los ou rejeitá-los.',
  },
  {
    slug: PERMISSIONS.ARTICLES_SCHEDULE,
    title: 'Agendar publicações',
    description: 'Agenda a publicação de artigos já aprovados.',
  },
  {
    slug: PERMISSIONS.ARTICLES_EDIT_ANY,
    title: 'Editar artigos de outros',
    description: 'Altera artigos criados por outras contas.',
  },
  {
    slug: PERMISSIONS.MEDIA_UPLOAD,
    title: 'Carregar multimédia',
    description: 'Envia imagens para a biblioteca.',
  },
  {
    slug: PERMISSIONS.MEDIA_DELETE,
    title: 'Eliminar multimédia',
    description: 'Remove ficheiros da biblioteca.',
  },
  {
    slug: PERMISSIONS.CATEGORIES_MANAGE,
    title: 'Gerir categorias',
    description: 'Cria e organiza as categorias do portal.',
  },
  {
    slug: PERMISSIONS.TAGS_MANAGE,
    title: 'Gerir etiquetas',
    description: 'Cria e organiza as etiquetas.',
  },
  {
    slug: PERMISSIONS.OPINIONS_MANAGE,
    title: 'Gerir opiniões',
    description: 'Trata e arquiva opiniões enviadas pelo público.',
  },
  {
    slug: PERMISSIONS.REPORTS_READ,
    title: 'Consultar relatórios',
    description: 'Vê métricas e relatórios editoriais.',
  },
  {
    slug: PERMISSIONS.AUDIT_READ,
    title: 'Consultar auditoria',
    description: 'Vê o registo de acções no painel.',
  },
  {
    slug: PERMISSIONS.ADS_READ,
    title: 'Consultar publicidade',
    description: 'Vê campanhas, espaços e relatórios de publicidade.',
  },
  {
    slug: PERMISSIONS.ADS_MANAGE,
    title: 'Gerir publicidade',
    description: 'Cria, edita, pausa e remove campanhas publicitárias.',
  },
]

const GRANTABLE_SLUGS = new Set<PermissionSlug>(GRANTABLE_PERMISSIONS.map((item) => item.slug))

export function isGrantablePermission(slug: string): slug is PermissionSlug {
  return GRANTABLE_SLUGS.has(slug as PermissionSlug)
}

export const ROLE_PERMISSION_MAP: Record<string, PermissionSlug[]> = {
  [ROLE_SLUGS.JOURNALIST]: JOURNALIST,
  [ROLE_SLUGS.EDITOR]: EDITOR,
  [ROLE_SLUGS.EDITORIAL_DIRECTOR]: EDITORIAL_DIRECTOR,
  [ROLE_SLUGS.MEDIA_MANAGER]: MEDIA_MANAGER,
  [ROLE_SLUGS.COLLABORATOR]: COLLABORATOR,
  [ROLE_SLUGS.ADMIN]: ADMIN,
  [ROLE_SLUGS.SUPERADMIN]: ADMIN,
}

export const ROLE_META: Record<
  string,
  { name: string; description: string }
> = {
  [ROLE_SLUGS.SUPERADMIN]: {
    name: 'Superadministrador',
    description: 'Acesso total, incluindo gestão de funções.',
  },
  [ROLE_SLUGS.ADMIN]: {
    name: 'Administrador',
    description: 'Gestão completa do painel editorial.',
  },
  [ROLE_SLUGS.EDITORIAL_DIRECTOR]: {
    name: 'Director editorial',
    description: 'Publicação, agendamento e supervisão editorial.',
  },
  [ROLE_SLUGS.EDITOR]: {
    name: 'Editor',
    description: 'Revisão, aprovação e organização de conteúdos.',
  },
  [ROLE_SLUGS.JOURNALIST]: {
    name: 'Jornalista',
    description: 'Criação e edição de artigos próprios.',
  },
  [ROLE_SLUGS.MEDIA_MANAGER]: {
    name: 'Gestor de multimédia',
    description: 'Biblioteca de ficheiros e imagens.',
  },
  [ROLE_SLUGS.COLLABORATOR]: {
    name: 'Colaborador',
    description: 'Acesso limitado a consulta e multimédia.',
  },
}
