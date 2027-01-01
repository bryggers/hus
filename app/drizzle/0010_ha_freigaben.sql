ALTER TABLE "api_schluessel" ADD COLUMN "ha_freigaben" jsonb;--> statement-breakpoint
ALTER TABLE "zugang" ADD COLUMN "nur_lesen" boolean DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE "api_schluessel"
SET "ha_freigaben" = jsonb_build_object(
	'lesen', true, 'ablaeufe', bereich = 'haushalt', 'rolllaeden', bereich = 'haushalt',
	'verbinden', bereich = 'haushalt' AND angelegt_von IS NOT NULL,
	'namen', false, 'sicherheit', false, 'passkeys', false
)
WHERE name IN ('Home Assistant', 'Home Assistant (App)') OR id IN (SELECT ueber_schluessel FROM zugang);
