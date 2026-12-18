CREATE TABLE `ad_slots` (
	`id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`slug` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`name` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`location` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`recommended_width` int NOT NULL,
	`recommended_height` int NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` timestamp NOT NULL DEFAULT (CURRENT_TIMESTAMP),
	`updated_at` timestamp NOT NULL DEFAULT (CURRENT_TIMESTAMP) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `ad_slots_id` PRIMARY KEY(`id`),
	CONSTRAINT `ad_slots_slug_uq` UNIQUE(`slug`)
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ad_campaigns` (
	`id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`slot_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`name` varchar(160) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`advertiser` varchar(160) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`destination_url` varchar(1000) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`alt_text` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT '',
	`open_in_new_tab` boolean NOT NULL DEFAULT true,
	`status` varchar(16) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL DEFAULT 'paused',
	`priority` int NOT NULL DEFAULT 0,
	`starts_at` datetime(3) NOT NULL,
	`ends_at` datetime(3) NOT NULL,
	`current_creative_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci,
	`impressions_total` int NOT NULL DEFAULT 0,
	`clicks_total` int NOT NULL DEFAULT 0,
	`viewable_ms_total` bigint NOT NULL DEFAULT 0,
	`created_by_user_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci,
	`updated_by_user_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci,
	`deleted_at` datetime(3),
	`created_at` timestamp NOT NULL DEFAULT (CURRENT_TIMESTAMP),
	`updated_at` timestamp NOT NULL DEFAULT (CURRENT_TIMESTAMP) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `ad_campaigns_id` PRIMARY KEY(`id`)
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ad_creatives` (
	`id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`campaign_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`original_name` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`mime_type` varchar(120) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`size_bytes` int NOT NULL,
	`width` int NOT NULL,
	`height` int NOT NULL,
	`storage_key` varchar(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`is_current` boolean NOT NULL DEFAULT true,
	`created_at` timestamp NOT NULL DEFAULT (CURRENT_TIMESTAMP),
	CONSTRAINT `ad_creatives_id` PRIMARY KEY(`id`),
	CONSTRAINT `ad_creatives_storage_key_uq` UNIQUE(`storage_key`)
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ad_impressions` (
	`id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`campaign_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`slot_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`session_hash` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`view_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`day` varchar(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (CURRENT_TIMESTAMP),
	CONSTRAINT `ad_impressions_id` PRIMARY KEY(`id`),
	CONSTRAINT `ad_impressions_view_uq` UNIQUE(`view_id`)
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ad_clicks` (
	`id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`campaign_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`slot_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`session_hash` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`view_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci,
	`day` varchar(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (CURRENT_TIMESTAMP),
	CONSTRAINT `ad_clicks_id` PRIMARY KEY(`id`)
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ad_visibility_events` (
	`id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`campaign_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`slot_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`session_hash` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`view_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`visible_ms` int NOT NULL,
	`day` varchar(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (CURRENT_TIMESTAMP),
	CONSTRAINT `ad_visibility_events_id` PRIMARY KEY(`id`)
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ad_view_sessions` (
	`view_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`campaign_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`session_hash` varchar(64) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`visible_ms` int NOT NULL DEFAULT 0,
	`updated_at` timestamp NOT NULL DEFAULT (CURRENT_TIMESTAMP) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `ad_view_sessions_view_id` PRIMARY KEY(`view_id`)
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
CREATE TABLE `ad_stats_daily` (
	`id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`campaign_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`slot_id` varchar(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`day` varchar(10) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL,
	`impressions` int NOT NULL DEFAULT 0,
	`clicks` int NOT NULL DEFAULT 0,
	`viewable_ms` bigint NOT NULL DEFAULT 0,
	`updated_at` timestamp NOT NULL DEFAULT (CURRENT_TIMESTAMP) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `ad_stats_daily_id` PRIMARY KEY(`id`),
	CONSTRAINT `ad_stats_daily_uq` UNIQUE(`campaign_id`,`slot_id`,`day`)
) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
--> statement-breakpoint
ALTER TABLE `ad_campaigns` ADD CONSTRAINT `ad_campaigns_slot_id_ad_slots_id_fk` FOREIGN KEY (`slot_id`) REFERENCES `ad_slots`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE `ad_campaigns` ADD CONSTRAINT `ad_campaigns_created_by_user_id_users_id_fk` FOREIGN KEY (`created_by_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE `ad_campaigns` ADD CONSTRAINT `ad_campaigns_updated_by_user_id_users_id_fk` FOREIGN KEY (`updated_by_user_id`) REFERENCES `users`(`id`) ON DELETE SET NULL ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE `ad_creatives` ADD CONSTRAINT `ad_creatives_campaign_id_ad_campaigns_id_fk` FOREIGN KEY (`campaign_id`) REFERENCES `ad_campaigns`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE `ad_impressions` ADD CONSTRAINT `ad_impressions_campaign_id_ad_campaigns_id_fk` FOREIGN KEY (`campaign_id`) REFERENCES `ad_campaigns`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE `ad_impressions` ADD CONSTRAINT `ad_impressions_slot_id_ad_slots_id_fk` FOREIGN KEY (`slot_id`) REFERENCES `ad_slots`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE `ad_clicks` ADD CONSTRAINT `ad_clicks_campaign_id_ad_campaigns_id_fk` FOREIGN KEY (`campaign_id`) REFERENCES `ad_campaigns`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE `ad_clicks` ADD CONSTRAINT `ad_clicks_slot_id_ad_slots_id_fk` FOREIGN KEY (`slot_id`) REFERENCES `ad_slots`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE `ad_visibility_events` ADD CONSTRAINT `ad_visibility_events_campaign_id_ad_campaigns_id_fk` FOREIGN KEY (`campaign_id`) REFERENCES `ad_campaigns`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE `ad_visibility_events` ADD CONSTRAINT `ad_visibility_events_slot_id_ad_slots_id_fk` FOREIGN KEY (`slot_id`) REFERENCES `ad_slots`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE `ad_view_sessions` ADD CONSTRAINT `ad_view_sessions_campaign_id_ad_campaigns_id_fk` FOREIGN KEY (`campaign_id`) REFERENCES `ad_campaigns`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE `ad_stats_daily` ADD CONSTRAINT `ad_stats_daily_campaign_id_ad_campaigns_id_fk` FOREIGN KEY (`campaign_id`) REFERENCES `ad_campaigns`(`id`) ON DELETE CASCADE ON UPDATE NO ACTION;
--> statement-breakpoint
ALTER TABLE `ad_stats_daily` ADD CONSTRAINT `ad_stats_daily_slot_id_ad_slots_id_fk` FOREIGN KEY (`slot_id`) REFERENCES `ad_slots`(`id`) ON DELETE RESTRICT ON UPDATE NO ACTION;
--> statement-breakpoint
CREATE INDEX `ad_campaigns_slot_status_idx` ON `ad_campaigns` (`slot_id`,`status`,`starts_at`,`ends_at`);
--> statement-breakpoint
CREATE INDEX `ad_campaigns_deleted_idx` ON `ad_campaigns` (`deleted_at`);
--> statement-breakpoint
CREATE INDEX `ad_campaigns_priority_idx` ON `ad_campaigns` (`slot_id`,`priority`);
--> statement-breakpoint
CREATE INDEX `ad_creatives_campaign_idx` ON `ad_creatives` (`campaign_id`,`is_current`);
--> statement-breakpoint
CREATE INDEX `ad_impressions_campaign_day_idx` ON `ad_impressions` (`campaign_id`,`day`);
--> statement-breakpoint
CREATE INDEX `ad_impressions_created_idx` ON `ad_impressions` (`created_at`);
--> statement-breakpoint
CREATE INDEX `ad_clicks_campaign_day_idx` ON `ad_clicks` (`campaign_id`,`day`);
--> statement-breakpoint
CREATE INDEX `ad_clicks_created_idx` ON `ad_clicks` (`created_at`);
--> statement-breakpoint
CREATE INDEX `ad_clicks_session_idx` ON `ad_clicks` (`session_hash`,`campaign_id`,`created_at`);
--> statement-breakpoint
CREATE INDEX `ad_visibility_campaign_day_idx` ON `ad_visibility_events` (`campaign_id`,`day`);
--> statement-breakpoint
CREATE INDEX `ad_visibility_view_idx` ON `ad_visibility_events` (`view_id`);
--> statement-breakpoint
CREATE INDEX `ad_view_sessions_campaign_idx` ON `ad_view_sessions` (`campaign_id`);
--> statement-breakpoint
CREATE INDEX `ad_stats_daily_day_idx` ON `ad_stats_daily` (`day`);
--> statement-breakpoint
CREATE INDEX `ad_stats_daily_slot_day_idx` ON `ad_stats_daily` (`slot_id`,`day`);
