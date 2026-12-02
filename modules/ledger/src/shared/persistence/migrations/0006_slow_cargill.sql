ALTER TABLE `transaction_revision` ADD `destinationAccountId` text REFERENCES account(id) ON UPDATE no action ON DELETE set null;--> statement-breakpoint
ALTER TABLE `transaction_settlement` ADD `destinationAccountId` text REFERENCES account(id) ON UPDATE no action ON DELETE set null;--> statement-breakpoint
ALTER TABLE `transaction` ADD `kind` text DEFAULT 'entry' NOT NULL;