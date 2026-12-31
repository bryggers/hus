-- Skripte, die schon als Knopf in einem Raum stehen, gehen weiter wie bisher. Neue richten sich danach, was sie anfassen.
UPDATE "geraet" SET "angaben" = coalesce("angaben", '{}'::jsonb) || '{"freigabe": false}'::jsonb WHERE "id" LIKE 'script.%' AND "sichtbar" IS TRUE AND NOT coalesce("angaben", '{}'::jsonb) ? 'freigabe';
