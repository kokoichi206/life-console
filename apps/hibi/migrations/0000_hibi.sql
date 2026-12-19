CREATE TABLE `approvals` (
	`id` integer PRIMARY KEY NOT NULL,
	`admin` text NOT NULL,
	`target` text NOT NULL,
	`at` integer NOT NULL,
	`before` text NOT NULL,
	`after` text NOT NULL,
	FOREIGN KEY (`admin`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`target`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `follows` (
	`user` text NOT NULL,
	`target` text NOT NULL,
	PRIMARY KEY(`user`, `target`),
	FOREIGN KEY (`user`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`target`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `hearts` (
	`user` text NOT NULL,
	`entry` text NOT NULL,
	PRIMARY KEY(`user`, `entry`),
	FOREIGN KEY (`user`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `members` (
	`id` text PRIMARY KEY NOT NULL,
	`sub` text NOT NULL,
	`email` text NOT NULL,
	`name` text NOT NULL,
	`bio` text DEFAULT '' NOT NULL,
	`status` text NOT NULL,
	`joined` integer NOT NULL,
	`policy` text NOT NULL,
	`auto` integer DEFAULT true NOT NULL,
	`baseline` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `members_sub_unique` ON `members` (`sub`);--> statement-breakpoint
CREATE TABLE `records` (
	`id` text PRIMARY KEY NOT NULL,
	`author` text NOT NULL,
	`date` text NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`memo` text NOT NULL,
	`photo` text,
	`manual` integer,
	`estimate` text,
	`kg` real,
	`bodyFat` real,
	`revision` text NOT NULL,
	FOREIGN KEY (`author`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `timeline` ON `records` (`date`);--> statement-breakpoint
CREATE TABLE `sessions` (
	`digest` text PRIMARY KEY NOT NULL,
	`user` text NOT NULL,
	`expires` integer NOT NULL,
	FOREIGN KEY (`user`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `user_sessions` ON `sessions` (`user`);--> statement-breakpoint
CREATE TABLE `strava` (
	`user` text PRIMARY KEY NOT NULL,
	`athlete` integer NOT NULL,
	`encrypted` text NOT NULL,
	FOREIGN KEY (`user`) REFERENCES `members`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `strava_athlete_unique` ON `strava` (`athlete`);