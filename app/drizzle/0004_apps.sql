CREATE TABLE "fernsehapp" (
	"kennung" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"art" text,
	"mime" text,
	"daten" "bytea",
	"geholt_am" timestamp with time zone
);
