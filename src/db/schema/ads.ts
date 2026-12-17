import {
  bigint,
  boolean,
  datetime,
  index,
  int,
  mysqlTable,
  timestamp,
  uniqueIndex,
  varchar,
} from 'drizzle-orm/mysql-core'
import { sql } from 'drizzle-orm'
import { users } from './auth.js'

/** Espaços publicitários do portal. */
export const adSlots = mysqlTable(
  'ad_slots',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    slug: varchar('slug', { length: 64 }).notNull(),
    name: varchar('name', { length: 120 }).notNull(),
    location: varchar('location', { length: 255 }).notNull(),
    recommendedWidth: int('recommended_width').notNull(),
    recommendedHeight: int('recommended_height').notNull(),
    sortOrder: int('sort_order').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
      .onUpdateNow(),
  },
  (table) => [uniqueIndex('ad_slots_slug_uq').on(table.slug)],
)

export const adCampaigns = mysqlTable(
  'ad_campaigns',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    slotId: varchar('slot_id', { length: 36 })
      .notNull()
      .references(() => adSlots.id, { onDelete: 'restrict' }),
    name: varchar('name', { length: 160 }).notNull(),
    advertiser: varchar('advertiser', { length: 160 }).notNull(),
    destinationUrl: varchar('destination_url', { length: 1000 }).notNull(),
    altText: varchar('alt_text', { length: 255 }).notNull().default(''),
    openInNewTab: boolean('open_in_new_tab').notNull().default(true),
    /** Intenção administrativa: active | paused. Agendada/expirada derivam das datas. */
    status: varchar('status', { length: 16 }).notNull().default('paused'),
    priority: int('priority').notNull().default(0),
    /** Categoria da homepage após a qual a publicidade entre categorias aparece. */
    afterCategorySlug: varchar('after_category_slug', { length: 64 }),
    startsAt: datetime('starts_at', { mode: 'date', fsp: 3 }).notNull(),
    endsAt: datetime('ends_at', { mode: 'date', fsp: 3 }).notNull(),
    currentCreativeId: varchar('current_creative_id', { length: 36 }),
    impressionsTotal: int('impressions_total').notNull().default(0),
    clicksTotal: int('clicks_total').notNull().default(0),
    viewableMsTotal: bigint('viewable_ms_total', { mode: 'number' }).notNull().default(0),
    createdByUserId: varchar('created_by_user_id', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    updatedByUserId: varchar('updated_by_user_id', { length: 36 }).references(() => users.id, {
      onDelete: 'set null',
    }),
    deletedAt: datetime('deleted_at', { mode: 'date', fsp: 3 }),
    createdAt: timestamp('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
    updatedAt: timestamp('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
      .onUpdateNow(),
  },
  (table) => [
    index('ad_campaigns_slot_status_idx').on(table.slotId, table.status, table.startsAt, table.endsAt),
    index('ad_campaigns_deleted_idx').on(table.deletedAt),
    index('ad_campaigns_priority_idx').on(table.slotId, table.priority),
    index('ad_campaigns_infeed_category_idx').on(table.slotId, table.afterCategorySlug),
  ],
)

export const adCreatives = mysqlTable(
  'ad_creatives',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    campaignId: varchar('campaign_id', { length: 36 })
      .notNull()
      .references(() => adCampaigns.id, { onDelete: 'cascade' }),
    originalName: varchar('original_name', { length: 255 }).notNull(),
    mimeType: varchar('mime_type', { length: 120 }).notNull(),
    sizeBytes: int('size_bytes').notNull(),
    width: int('width').notNull(),
    height: int('height').notNull(),
    storageKey: varchar('storage_key', { length: 255 }).notNull(),
    isCurrent: boolean('is_current').notNull().default(true),
    createdAt: timestamp('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex('ad_creatives_storage_key_uq').on(table.storageKey),
    index('ad_creatives_campaign_idx').on(table.campaignId, table.isCurrent),
  ],
)

export const adImpressions = mysqlTable(
  'ad_impressions',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    campaignId: varchar('campaign_id', { length: 36 })
      .notNull()
      .references(() => adCampaigns.id, { onDelete: 'cascade' }),
    slotId: varchar('slot_id', { length: 36 })
      .notNull()
      .references(() => adSlots.id, { onDelete: 'restrict' }),
    sessionHash: varchar('session_hash', { length: 64 }).notNull(),
    viewId: varchar('view_id', { length: 36 }).notNull(),
    day: varchar('day', { length: 10 }).notNull(),
    createdAt: timestamp('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    uniqueIndex('ad_impressions_view_uq').on(table.viewId),
    index('ad_impressions_campaign_day_idx').on(table.campaignId, table.day),
    index('ad_impressions_created_idx').on(table.createdAt),
  ],
)

export const adClicks = mysqlTable(
  'ad_clicks',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    campaignId: varchar('campaign_id', { length: 36 })
      .notNull()
      .references(() => adCampaigns.id, { onDelete: 'cascade' }),
    slotId: varchar('slot_id', { length: 36 })
      .notNull()
      .references(() => adSlots.id, { onDelete: 'restrict' }),
    sessionHash: varchar('session_hash', { length: 64 }).notNull(),
    viewId: varchar('view_id', { length: 36 }),
    day: varchar('day', { length: 10 }).notNull(),
    createdAt: timestamp('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    index('ad_clicks_campaign_day_idx').on(table.campaignId, table.day),
    index('ad_clicks_created_idx').on(table.createdAt),
    index('ad_clicks_session_idx').on(table.sessionHash, table.campaignId, table.createdAt),
  ],
)

export const adVisibilityEvents = mysqlTable(
  'ad_visibility_events',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    campaignId: varchar('campaign_id', { length: 36 })
      .notNull()
      .references(() => adCampaigns.id, { onDelete: 'cascade' }),
    slotId: varchar('slot_id', { length: 36 })
      .notNull()
      .references(() => adSlots.id, { onDelete: 'restrict' }),
    sessionHash: varchar('session_hash', { length: 64 }).notNull(),
    viewId: varchar('view_id', { length: 36 }).notNull(),
    visibleMs: int('visible_ms').notNull(),
    day: varchar('day', { length: 10 }).notNull(),
    createdAt: timestamp('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
  },
  (table) => [
    index('ad_visibility_campaign_day_idx').on(table.campaignId, table.day),
    index('ad_visibility_view_idx').on(table.viewId),
  ],
)

/** Acumulado por visualização, para somar só o delta de tempo visível. */
export const adViewSessions = mysqlTable(
  'ad_view_sessions',
  {
    viewId: varchar('view_id', { length: 36 }).primaryKey(),
    campaignId: varchar('campaign_id', { length: 36 })
      .notNull()
      .references(() => adCampaigns.id, { onDelete: 'cascade' }),
    sessionHash: varchar('session_hash', { length: 64 }).notNull(),
    visibleMs: int('visible_ms').notNull().default(0),
    updatedAt: timestamp('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
      .onUpdateNow(),
  },
  (table) => [index('ad_view_sessions_campaign_idx').on(table.campaignId)],
)

export const adStatsDaily = mysqlTable(
  'ad_stats_daily',
  {
    id: varchar('id', { length: 36 }).primaryKey(),
    campaignId: varchar('campaign_id', { length: 36 })
      .notNull()
      .references(() => adCampaigns.id, { onDelete: 'cascade' }),
    slotId: varchar('slot_id', { length: 36 })
      .notNull()
      .references(() => adSlots.id, { onDelete: 'restrict' }),
    day: varchar('day', { length: 10 }).notNull(),
    impressions: int('impressions').notNull().default(0),
    clicks: int('clicks').notNull().default(0),
    viewableMs: bigint('viewable_ms', { mode: 'number' }).notNull().default(0),
    updatedAt: timestamp('updated_at')
      .notNull()
      .default(sql`CURRENT_TIMESTAMP`)
      .onUpdateNow(),
  },
  (table) => [
    uniqueIndex('ad_stats_daily_uq').on(table.campaignId, table.slotId, table.day),
    index('ad_stats_daily_day_idx').on(table.day),
    index('ad_stats_daily_slot_day_idx').on(table.slotId, table.day),
  ],
)
