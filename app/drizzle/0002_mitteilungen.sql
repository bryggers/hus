CREATE TABLE "fertig_meldung" (
	"benutzer_id" uuid NOT NULL,
	"geraet_id" text NOT NULL,
	"an" boolean DEFAULT true NOT NULL,
	"fertig_um" timestamp with time zone,
	"gesehen" boolean DEFAULT true NOT NULL,
	"offen" boolean DEFAULT false NOT NULL,
	CONSTRAINT "fertig_meldung_benutzer_id_geraet_id_pk" PRIMARY KEY("benutzer_id","geraet_id")
);
--> statement-breakpoint
CREATE TABLE "push_anmeldung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"benutzer_id" uuid NOT NULL,
	"sitzung" text,
	"endpunkt" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"geraetename" text,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"zuletzt_benutzt_am" timestamp with time zone,
	"letzter_fehler" text
);
--> statement-breakpoint
ALTER TABLE "benutzer" ADD COLUMN "ruhe_von" integer DEFAULT 22;--> statement-breakpoint
ALTER TABLE "benutzer" ADD COLUMN "ruhe_bis" integer DEFAULT 7;--> statement-breakpoint
ALTER TABLE "fertig_meldung" ADD CONSTRAINT "fertig_meldung_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_anmeldung" ADD CONSTRAINT "push_anmeldung_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "push_endpunkt_idx" ON "push_anmeldung" USING btree ("endpunkt");