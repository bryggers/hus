CREATE TABLE "ablauf" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"titel" text NOT NULL,
	"neben" text,
	"symbol" text DEFAULT 'moon' NOT NULL,
	"entity" text NOT NULL,
	"von" integer,
	"bis" integer,
	"pruefungen" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"rang" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "benutzer" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"oidc_sub" text,
	"passwort_hash" text,
	"benutzername" text NOT NULL,
	"anzeigename" text NOT NULL,
	"email" text,
	"bild_url" text,
	"rolle" text DEFAULT 'alles' NOT NULL,
	"abgeglichen_am" timestamp with time zone,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"zuletzt_gesehen_am" timestamp with time zone,
	"entfernt_am" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "benutzer_bild" (
	"benutzer_id" uuid PRIMARY KEY NOT NULL,
	"mime" text NOT NULL,
	"daten" "bytea" NOT NULL,
	"etag" text,
	"eigen" boolean DEFAULT false NOT NULL,
	"geholt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "einladung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"angelegt_von" uuid NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"laeuft_ab_am" timestamp with time zone NOT NULL,
	"eingeloest_von" uuid,
	"eingeloest_am" timestamp with time zone,
	CONSTRAINT "einladung_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "einstellung" (
	"schluessel" text PRIMARY KEY NOT NULL,
	"wert" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "geraet" (
	"id" text PRIMARY KEY NOT NULL,
	"sichtbar" boolean,
	"name" text,
	"symbol" text,
	"raum" text,
	"art" text,
	"rang" integer,
	"angaben" jsonb
);
--> statement-breakpoint
CREATE TABLE "passkey" (
	"id" text PRIMARY KEY NOT NULL,
	"benutzer_id" uuid NOT NULL,
	"oeffentlich" "bytea" NOT NULL,
	"zaehler" integer DEFAULT 0 NOT NULL,
	"transporte" jsonb,
	"name" text NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"zuletzt_am" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "passwort_link" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"benutzer_id" uuid NOT NULL,
	"angelegt_von" uuid,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"laeuft_ab_am" timestamp with time zone NOT NULL,
	"eingeloest_am" timestamp with time zone,
	CONSTRAINT "passwort_link_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "protokoll" (
	"id" serial PRIMARY KEY NOT NULL,
	"am" timestamp with time zone DEFAULT now() NOT NULL,
	"benutzer_id" uuid,
	"geraet" text NOT NULL,
	"text" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "raum" (
	"id" text PRIMARY KEY NOT NULL,
	"sichtbar" boolean,
	"name" text,
	"etage" text,
	"rang" integer,
	"gross" boolean,
	"temperatur" text,
	"feuchte" text
);
--> statement-breakpoint
CREATE TABLE "sitzung" (
	"id" text PRIMARY KEY NOT NULL,
	"benutzer_id" uuid NOT NULL,
	"erstellt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"laeuft_ab_am" timestamp with time zone NOT NULL,
	"refresh_token" text
);
--> statement-breakpoint
CREATE TABLE "zugang" (
	"dienst" text PRIMARY KEY NOT NULL,
	"url" text,
	"schluessel" text,
	"angelegt_von" uuid,
	"geaendert_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "benutzer_bild" ADD CONSTRAINT "benutzer_bild_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "einladung" ADD CONSTRAINT "einladung_angelegt_von_benutzer_id_fk" FOREIGN KEY ("angelegt_von") REFERENCES "public"."benutzer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "einladung" ADD CONSTRAINT "einladung_eingeloest_von_benutzer_id_fk" FOREIGN KEY ("eingeloest_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "passkey" ADD CONSTRAINT "passkey_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "passwort_link" ADD CONSTRAINT "passwort_link_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "passwort_link" ADD CONSTRAINT "passwort_link_angelegt_von_benutzer_id_fk" FOREIGN KEY ("angelegt_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "protokoll" ADD CONSTRAINT "protokoll_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sitzung" ADD CONSTRAINT "sitzung_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "zugang" ADD CONSTRAINT "zugang_angelegt_von_benutzer_id_fk" FOREIGN KEY ("angelegt_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "benutzer_oidc_sub_idx" ON "benutzer" USING btree ("oidc_sub");--> statement-breakpoint
CREATE UNIQUE INDEX "benutzer_lokal_name_idx" ON "benutzer" USING btree (lower("benutzername")) WHERE "benutzer"."passwort_hash" is not null;--> statement-breakpoint
CREATE INDEX "passkey_benutzer_idx" ON "passkey" USING btree ("benutzer_id");--> statement-breakpoint
CREATE INDEX "protokoll_am_idx" ON "protokoll" USING btree ("am");--> statement-breakpoint
CREATE INDEX "sitzung_benutzer_idx" ON "sitzung" USING btree ("benutzer_id");