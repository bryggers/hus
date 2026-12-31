CREATE TABLE "kennung" (
	"id" text PRIMARY KEY NOT NULL,
	"nummer" text NOT NULL,
	"geraet" text,
	"integration" text,
	"geschuetzt" boolean DEFAULT false NOT NULL
);
