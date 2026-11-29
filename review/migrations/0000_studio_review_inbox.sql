CREATE TABLE `review_inbox` (
	`submission_key` text PRIMARY KEY NOT NULL,
	`digest` text NOT NULL,
	`reference` text NOT NULL,
	`kind` text NOT NULL,
	`project` text NOT NULL,
	`created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `review_created_at` ON `review_inbox` (`created_at`);