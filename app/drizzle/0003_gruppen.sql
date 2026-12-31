ALTER TABLE "benutzer" ADD COLUMN "gruppen" text[];--> statement-breakpoint
-- Beim nächsten Seitenaufruf für alle neu fragen: Bis dahin weiß Hus von niemandem, zu welchen Gruppen er gehört.
UPDATE "benutzer" SET "abgeglichen_am" = NULL WHERE "oidc_sub" IS NOT NULL;
