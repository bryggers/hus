/** Platz für das Auto in der Leiste und für die Bilder daneben. Dieselben Grenzen gelten für die Datei und beim Einrichten in Hus. */
export const autolaenge = (symbol: boolean, preis: boolean) => preis ? (symbol ? 7 : 8) : symbol ? 13 : 16;
export const PERSONEN_HOECHSTENS = 4;
export const ORTE_HOECHSTENS = 100;
export const ORTSLAENGE = 20;
