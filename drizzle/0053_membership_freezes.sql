CREATE TABLE `membership_freezes` (
	`id` text PRIMARY KEY NOT NULL,
	`order_id` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text NOT NULL,
	`owed_days` integer NOT NULL,
	`resume_on` text NOT NULL,
	`payments_at_freeze` integer,
	`approved_by` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "membership_freeze_dates" CHECK("membership_freezes"."start_date" GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' AND "membership_freezes"."end_date" >= "membership_freezes"."start_date" AND "membership_freezes"."resume_on" >= "membership_freezes"."end_date" AND "membership_freezes"."owed_days" >= 0)
);
--> statement-breakpoint
CREATE INDEX `membership_freezes_order` ON `membership_freezes` (`order_id`,`end_date`);