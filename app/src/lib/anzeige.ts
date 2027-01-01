/** Ein Konto je Bildschirm. Ohne eigene Wahl bleibt die bisherige Wandansicht erhalten. */
import { in_ruhe, type Ruhe } from './zeit';
import type { Geraet, Haus } from './haus';
import { FERTIG_S, maschinenplatz, type Platz } from './wand';

export const ANSICHTEN = {
	flur: 'Flur',
	kueche: 'Küche',
	licht: 'Lichtplan',
	nacht: 'Nacht',
	garage: 'Garage',
	waesche: 'Waschküche',
	wohnen: 'Wohnzimmer',
	klassisch: 'Küchenmonitor (16:9)'
} as const;
export type Ansicht = keyof typeof ANSICHTEN;
export const mit_plan = (a: Ansicht) => ['flur', 'licht', 'wohnen', 'klassisch'].includes(a);
export const mit_tipp = (a: Ansicht) => a === 'licht' || a === 'wohnen';
export const mit_maschinen = (a: Ansicht) => ['kueche', 'waesche', 'klassisch'].includes(a);
export const mit_personen = (a: Ansicht) => ['flur', 'kueche', 'klassisch'].includes(a);
export const mit_auto = (a: Ansicht) => ['garage', 'flur', 'klassisch'].includes(a);
export const mit_strom = (a: Ansicht) => ['garage', 'kueche', 'waesche', 'klassisch'].includes(a);
export const mit_muell = (a: Ansicht) => ['flur', 'kueche', 'klassisch'].includes(a);

export type Anzeige = {
	ansicht: Ansicht;
	/** Leer wählt die erste Etage, am klassischen Monitor alle. */
	etage: string;
	klima: string;
	nacht: Ruhe;
	auto: boolean;
	strom: boolean;
	muell: boolean;
	personen: string[];
	/** null nimmt auch neu hinzukommende Maschinen mit. */
	maschinen: string[] | null;
	/** Ausschließlich einzeln freigegebene Geräte. Eine leere Auswahl ist nur zum Lesen. */
	bedienen: string[];
};

export const NEUE_ANZEIGE: Anzeige = {
	ansicht: 'flur',
	etage: '',
	klima: '',
	nacht: null,
	auto: true,
	strom: true,
	muell: true,
	personen: [],
	maschinen: null,
	bedienen: []
};

/** Nur diese Angaben gehen an das Tablet. Insbesondere keine Kennungen von Personen. */
export type Wandprofil = Pick<Anzeige, 'ansicht' | 'nacht' | 'bedienen'>;
export const ansicht_jetzt = (profil: Wandprofil, jetzt: Date) => (in_ruhe(profil.nacht, jetzt) ? 'nacht' : profil.ansicht);

/** Die Küche nennt laufende und gerade fertige Maschinen. In der Waschküche sieht man auch, welche frei ist. */
export function maschinenzeiten(h: Haus, jetzt: Date, waesche: boolean): Platz[] {
	const sek = jetzt.getTime() / 1000;
	return Object.values(h.geraete)
		.filter((g) => g.art === 'maschine' && !g.leise && (waesche || g.an || g.programm || (g.fertig && sek < g.fertig.erkannt + FERTIG_S)))
		.sort((a, b) => Number(!!b.an) - Number(!!a.an) || a.rang - b.rang)
		.map((g, i) => {
			const p = { id: g.id, name: g.name, platz: i + 1 };
			if (g.weg || g.an == null) return { ...p, wert: 'unbekannt' };
			if (g.wartet) return { ...p, wert: 'wartet' };
			if (g.programm && !g.fertig_um) return { ...p, wert: g.programm.text };
			if (!g.an && !(g.fertig && sek < g.fertig.erkannt + FERTIG_S)) return { ...p, wert: 'aus' };
			const platz = maschinenplatz(g, i + 1, sek);
			const ende = g.fertig_um ?? g.fertig_etwa;
			if (!waesche || !g.an || !ende || ende <= sek) return platz;
			const minuten = Math.ceil((ende - sek) / 60);
			return {
				...platz,
				wert: (g.fertig_um ? '' : 'ca. ') + [minuten >= 60 && Math.floor(minuten / 60) + ' h', minuten % 60 && (minuten % 60) + ' min'].filter(Boolean).join(' ')
			};
		});
}

export function lichtgruppen(h: Haus, profil: Wandprofil) {
	const auswahl = new Set(profil.bedienen);
	const lampen = Object.values(h.geraete).filter((g) => g.art === 'licht' && g.symbol !== 'mond' && g.raum);
	return h.raeume.flatMap((raum) => {
		const alle = lampen.filter((g) => g.raum === raum.id);
		if (!alle.length) return [];
		const erlaubt = alle.filter((g) => auswahl.has(g.id));
		const l = erlaubt.length ? erlaubt : alle;
		return [{ raum, lampen: l, an: l.some((g) => g.an && !g.weg), unklar: l.some((g) => g.weg || g.an == null), bedienbar: erlaubt.length > 0 }];
	});
}

export const lichtziel = (raum: string, lampen: Geraet[], an: boolean) => ({
	id: `ecke:${raum}/Licht`,
	was: an ? 'aus' : 'an',
	ziele: lampen.map((g) => g.id)
});
