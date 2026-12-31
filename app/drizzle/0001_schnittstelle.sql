CREATE TABLE "anmeldung" (
	"id" integer PRIMARY KEY NOT NULL,
	"issuer" text,
	"client_id" text,
	"client_secret" text,
	"name" text,
	"scopes" text,
	"neue" text DEFAULT 'eingeladen' NOT NULL,
	"gruppen" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"emails" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"gruppen_kind" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"lokal" boolean DEFAULT true NOT NULL,
	"geaendert_von" uuid,
	"geaendert_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "api_schluessel" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"hash" text NOT NULL,
	"anfang" text NOT NULL,
	"bereich" text DEFAULT 'haushalt' NOT NULL,
	"angelegt_von" uuid,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"zuletzt_benutzt_am" timestamp with time zone,
	CONSTRAINT "api_schluessel_hash_unique" UNIQUE("hash")
);
--> statement-breakpoint
CREATE TABLE "haushalt" (
	"id" integer PRIMARY KEY NOT NULL,
	"instanz_id" uuid DEFAULT gen_random_uuid() NOT NULL
);
--> statement-breakpoint
DROP INDEX "benutzer_oidc_sub_idx";--> statement-breakpoint
ALTER TABLE "benutzer" ADD COLUMN "oidc_issuer" text;--> statement-breakpoint
ALTER TABLE "benutzer" ADD COLUMN "ha_benutzer_id" text;--> statement-breakpoint
ALTER TABLE "einladung" ADD COLUMN "rolle" text DEFAULT 'alles' NOT NULL;--> statement-breakpoint
ALTER TABLE "passkey" ADD COLUMN "seite" text;--> statement-breakpoint
ALTER TABLE "protokoll" ADD COLUMN "ueber" text;--> statement-breakpoint
ALTER TABLE "sitzung" ADD COLUMN "bestaetigt_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "zugang" ADD COLUMN "ueber_schluessel" uuid;--> statement-breakpoint
ALTER TABLE "anmeldung" ADD CONSTRAINT "anmeldung_geaendert_von_benutzer_id_fk" FOREIGN KEY ("geaendert_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "api_schluessel" ADD CONSTRAINT "api_schluessel_angelegt_von_benutzer_id_fk" FOREIGN KEY ("angelegt_von") REFERENCES "public"."benutzer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "benutzer_oidc_idx" ON "benutzer" USING btree ("oidc_issuer","oidc_sub");--> statement-breakpoint
CREATE UNIQUE INDEX "benutzer_ha_idx" ON "benutzer" USING btree ("ha_benutzer_id");