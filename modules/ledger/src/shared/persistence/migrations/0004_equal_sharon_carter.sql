-- CAP-9 (AD-017): settling an occurrence of a series now splits it out as a one-off, so a series
-- holds no settlements. Existing settlements of series are deleted: those occurrences go back to
-- Forecast inside their series. Settlements of one-offs stay.
ALTER TABLE `transaction` ADD `fromDate` text;--> statement-breakpoint
ALTER TABLE `transaction` ADD `notes` text;--> statement-breakpoint
ALTER TABLE `transaction` ADD `formerInstalmentNumber` integer;--> statement-breakpoint
ALTER TABLE `transaction` ADD `formerInstalmentTotal` integer;--> statement-breakpoint
DELETE FROM `transaction_settlement` WHERE `transactionId` IN (SELECT `id` FROM `transaction` WHERE `frequency` IS NOT NULL OR `instalmentStartNumber` IS NOT NULL);
