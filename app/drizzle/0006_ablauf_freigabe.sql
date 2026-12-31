ALTER TABLE "ablauf" ADD COLUMN "freigabe" boolean;--> statement-breakpoint
-- Was es schon gibt, startet weiter wie bisher. Neue Abläufe richten sich danach, was ihr Skript anfasst.
UPDATE "ablauf" SET "freigabe" = false;
