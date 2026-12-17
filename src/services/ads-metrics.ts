import { and, eq, gte, sql } from 'drizzle-orm'
import { db } from '../db/index.js'
import {
  adCampaigns,
  adClicks,
  adImpressions,
  adStatsDaily,
  adViewSessions,
  adVisibilityEvents,
} from '../db/schema/index.js'
import {
  MAX_VIEWABLE_DELTA_MS,
  MAX_VIEWABLE_PER_VIEW_MS,
  MIN_IMPRESSION_VISIBLE_MS,
  isUuid,
  type AdEventType,
} from '../lib/ads.js'
import { newId } from '../lib/ids.js'
import { luandaDay } from './analytics.js'
import { getServableCampaign, hashAdSession } from './ads.js'

async function bumpDaily(
  campaignId: string,
  slotId: string,
  day: string,
  patch: { impressions?: number; clicks?: number; viewableMs?: number },
) {
  const [existing] = await db
    .select()
    .from(adStatsDaily)
    .where(
      and(eq(adStatsDaily.campaignId, campaignId), eq(adStatsDaily.slotId, slotId), eq(adStatsDaily.day, day)),
    )
    .limit(1)
  if (existing) {
    await db
      .update(adStatsDaily)
      .set({
        impressions: existing.impressions + (patch.impressions ?? 0),
        clicks: existing.clicks + (patch.clicks ?? 0),
        viewableMs: Number(existing.viewableMs) + (patch.viewableMs ?? 0),
      })
      .where(eq(adStatsDaily.id, existing.id))
    return
  }
  await db.insert(adStatsDaily).values({
    id: newId(),
    campaignId,
    slotId,
    day,
    impressions: patch.impressions ?? 0,
    clicks: patch.clicks ?? 0,
    viewableMs: patch.viewableMs ?? 0,
  })
}

export async function recordAdEvent(input: {
  type: AdEventType
  campaignId: string
  slot: string
  sessionId: string
  viewId: string
  visibleMs?: number
  ip?: string | null
}) {
  if (!isUuid(input.campaignId) || !isUuid(input.sessionId) || !isUuid(input.viewId)) {
    return { recorded: false, reason: 'invalid_ids' }
  }
  const live = await getServableCampaign(input.campaignId)
  if (!live || live.slot.slug !== input.slot) return { recorded: false, reason: 'inactive' }

  const sessionHash = hashAdSession(input.sessionId, input.ip)
  const day = luandaDay()
  const campaignId = live.campaign.id
  const slotId = live.slot.id

  if (input.type === 'impression') {
    if ((input.visibleMs ?? 0) < MIN_IMPRESSION_VISIBLE_MS) {
      return { recorded: false, reason: 'not_viewable' }
    }
    try {
      await db.insert(adImpressions).values({
        id: newId(),
        campaignId,
        slotId,
        sessionHash,
        viewId: input.viewId,
        day,
      })
    } catch {
      return { recorded: false, reason: 'duplicate' }
    }
    await db
      .update(adCampaigns)
      .set({ impressionsTotal: sql`${adCampaigns.impressionsTotal} + 1` })
      .where(eq(adCampaigns.id, campaignId))
    await bumpDaily(campaignId, slotId, day, { impressions: 1 })
    return { recorded: true }
  }

  if (input.type === 'click') {
    const since = new Date(Date.now() - 1500)
    const [recent] = await db
      .select({ id: adClicks.id })
      .from(adClicks)
      .where(
        and(
          eq(adClicks.campaignId, campaignId),
          eq(adClicks.sessionHash, sessionHash),
          gte(adClicks.createdAt, since),
        ),
      )
      .limit(1)
    if (recent) return { recorded: false, reason: 'duplicate' }
    await db.insert(adClicks).values({
      id: newId(),
      campaignId,
      slotId,
      sessionHash,
      viewId: input.viewId,
      day,
    })
    await db
      .update(adCampaigns)
      .set({ clicksTotal: sql`${adCampaigns.clicksTotal} + 1` })
      .where(eq(adCampaigns.id, campaignId))
    await bumpDaily(campaignId, slotId, day, { clicks: 1 })
    return { recorded: true }
  }

  const claimed = Math.max(0, Math.min(Math.floor(input.visibleMs ?? 0), MAX_VIEWABLE_PER_VIEW_MS))
  const [existing] = await db
    .select()
    .from(adViewSessions)
    .where(eq(adViewSessions.viewId, input.viewId))
    .limit(1)
  const previous = existing?.visibleMs ?? 0
  if (claimed <= previous) return { recorded: false, reason: 'duplicate' }
  const delta = Math.min(claimed - previous, MAX_VIEWABLE_DELTA_MS)
  const next = Math.min(previous + delta, MAX_VIEWABLE_PER_VIEW_MS)
  const applied = next - previous
  if (applied <= 0) return { recorded: false, reason: 'capped' }

  if (existing) {
    if (existing.campaignId !== campaignId || existing.sessionHash !== sessionHash) {
      return { recorded: false, reason: 'mismatch' }
    }
    await db.update(adViewSessions).set({ visibleMs: next }).where(eq(adViewSessions.viewId, input.viewId))
  } else {
    await db.insert(adViewSessions).values({
      viewId: input.viewId,
      campaignId,
      sessionHash,
      visibleMs: next,
    })
  }
  await db.insert(adVisibilityEvents).values({
    id: newId(),
    campaignId,
    slotId,
    sessionHash,
    viewId: input.viewId,
    visibleMs: applied,
    day,
  })
  await db
    .update(adCampaigns)
    .set({ viewableMsTotal: sql`${adCampaigns.viewableMsTotal} + ${applied}` })
    .where(eq(adCampaigns.id, campaignId))
  await bumpDaily(campaignId, slotId, day, { viewableMs: applied })
  return { recorded: true, appliedMs: applied }
}
