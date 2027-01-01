/** Die Rückverbindung hat eigene Rechte in Home Assistant. Sie braucht keine Schaltrechte in Hus. */
export const NUR_LESEN = {
	lesen: true, ablaeufe: false, rolllaeden: false, verbinden: false,
	namen: false, sicherheit: false, passkeys: false
};
export type Freigaben = typeof NUR_LESEN;
export const rechte = Object.keys(NUR_LESEN) as (keyof Freigaben)[];

/** Ohne Übersicht gibt es auch keine Details über Aktionen oder ihre Ergebnisse. */
export function freigaben(werte: Partial<Freigaben>): Freigaben {
	const lesen = werte.lesen === true;
	return {
		lesen, ablaeufe: lesen && werte.ablaeufe === true, rolllaeden: lesen && werte.rolllaeden === true,
		verbinden: werte.verbinden === true, namen: lesen && werte.namen === true,
		sicherheit: lesen && werte.sicherheit === true, passkeys: lesen && werte.passkeys === true
	};
}

export const bereich_fuer = (f: Freigaben) => f.ablaeufe || f.rolllaeden ? 'haushalt' : 'lesen';
