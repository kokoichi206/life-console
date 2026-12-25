CREATE TABLE `business_closings` (
	`business_id` text NOT NULL,
	`month` text NOT NULL,
	`closing` text NOT NULL,
	PRIMARY KEY(`business_id`, `month`),
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `business_decisions` (
	`id` text PRIMARY KEY NOT NULL,
	`experiment_id` text NOT NULL,
	`choice` text NOT NULL,
	`result` text NOT NULL,
	`reason` text NOT NULL,
	`reviewed_for` text,
	`evidence` text,
	`next_at` text,
	`minutes` integer,
	`created_at` text NOT NULL,
	FOREIGN KEY (`experiment_id`) REFERENCES `business_experiments`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `business_decision_history` ON `business_decisions` (`experiment_id`,`created_at`);--> statement-breakpoint
CREATE TABLE `business_deliveries` (
	`source_id` text NOT NULL,
	`endpoint` text NOT NULL,
	`incident` integer NOT NULL,
	`claimed_at` text,
	PRIMARY KEY(`source_id`, `endpoint`),
	FOREIGN KEY (`source_id`) REFERENCES `business_sources`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`endpoint`) REFERENCES `push_subscriptions`(`endpoint`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `business_observations` (
	`business_id` text NOT NULL,
	`format` text NOT NULL,
	`provider` text NOT NULL,
	`subject` text NOT NULL,
	`start` text NOT NULL,
	`end` text NOT NULL,
	`period` text NOT NULL,
	`metric` text NOT NULL,
	`unit` text NOT NULL,
	`value` real,
	`state` text NOT NULL,
	`observed_at` text,
	`fetched_at` text NOT NULL,
	`source` text NOT NULL,
	`value_changed_at` text,
	PRIMARY KEY(`business_id`, `provider`, `subject`, `metric`, `unit`, `period`, `start`, `end`),
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `business_series_latest` ON `business_observations` (`business_id`,`provider`,`subject`,`metric`,`unit`,`period`,"end" desc,"start" desc);--> statement-breakpoint
CREATE INDEX `business_last_fetch` ON `business_observations` (`business_id`,`fetched_at`);--> statement-breakpoint
CREATE TABLE `business_replies` (
	`job_id` text PRIMARY KEY NOT NULL,
	`response_json` text NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `jobs`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `business_sources` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`recovered_at` text,
	`last_success` text,
	`first_day` text,
	`last_day` text,
	`gaps` text DEFAULT '' NOT NULL,
	`waiting` integer DEFAULT false NOT NULL,
	`notify` integer NOT NULL,
	`incident` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`id`) REFERENCES `schedules`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `business_tasks` (
	`task_id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`experiment_id` text,
	`assignee` text NOT NULL,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`experiment_id`) REFERENCES `business_experiments`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `businesses` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`repository_id` text,
	`goals` text NOT NULL,
	`policy` text NOT NULL,
	`delegate_review` integer NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`observation_revision` text,
	FOREIGN KEY (`repository_id`) REFERENCES `repositories`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `business_experiments` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`hypothesis` text NOT NULL,
	`change` text NOT NULL,
	`baseline` text NOT NULL,
	`metric` text NOT NULL,
	`series_key` text,
	`stop` text NOT NULL,
	`performed_at` text,
	`check_at` text,
	`pending` integer NOT NULL,
	`evidence_key` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `business_evidence` ON `business_experiments` (`business_id`,`evidence_key`);--> statement-breakpoint
CREATE TABLE `portfolio_goals` (
	`month` text PRIMARY KEY NOT NULL,
	`yen` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `jobs_task_kind_created_idx` ON `jobs` (`task_id`,`kind`,`created_at`);--> statement-breakpoint
CREATE INDEX `jobs_schedule_created_idx` ON `jobs` (`schedule_id`,`created_at`);