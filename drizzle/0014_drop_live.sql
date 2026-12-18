DROP TABLE IF EXISTS `live_coverage_updates`;
--> statement-breakpoint
DROP TABLE IF EXISTS `live_coverages`;
--> statement-breakpoint
DROP TABLE IF EXISTS `live_updates`;
--> statement-breakpoint
DELETE FROM `role_permissions`
WHERE `permission_id` IN (
  SELECT `id` FROM (
    SELECT `id` FROM `permissions` WHERE `slug` IN ('live.read', 'live.manage', 'live.publish')
  ) AS `live_permissions`
);
--> statement-breakpoint
DELETE FROM `user_permissions`
WHERE `permission_id` IN (
  SELECT `id` FROM (
    SELECT `id` FROM `permissions` WHERE `slug` IN ('live.read', 'live.manage', 'live.publish')
  ) AS `live_permissions`
);
--> statement-breakpoint
DELETE FROM `permissions` WHERE `slug` IN ('live.read', 'live.manage', 'live.publish');
--> statement-breakpoint
DELETE FROM `media_usages` WHERE `entity_type` IN ('live_coverage', 'live_coverage_update');
--> statement-breakpoint
DELETE FROM `page_view_daily` WHERE `entity_type` = 'live_coverage';
--> statement-breakpoint
DELETE FROM `page_view_sessions` WHERE `entity_type` = 'live_coverage';
--> statement-breakpoint
UPDATE `cookie_inventory` SET `is_active` = 0 WHERE `gate_key` IN ('youtube-embed', 'vimeo-embed');
--> statement-breakpoint
UPDATE `cookie_inventory` SET `used_on` = 'Artigos, vídeos e galerias' WHERE `cookie_name` = 'kn:view:*';
--> statement-breakpoint
UPDATE `cookie_integrations` SET `purpose` = 'Conta visualizações de artigos, vídeos e galerias. Não carrega nenhum script externo.' WHERE `slug` = 'medicao-interna';
