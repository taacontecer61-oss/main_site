ALTER TABLE `ad_campaigns` ADD `after_category_slug` varchar(64) NULL;
--> statement-breakpoint
CREATE INDEX `ad_campaigns_infeed_category_idx` ON `ad_campaigns` (`slot_id`,`after_category_slug`);
