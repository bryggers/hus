-- Erste Schritte sind für neue Haushalte. Wer Hus schon benutzt, hat sie hinter sich.
INSERT INTO "einstellung" ("schluessel", "wert") SELECT 'erste_schritte', 'aus' WHERE EXISTS (SELECT 1 FROM "benutzer") ON CONFLICT DO NOTHING;
