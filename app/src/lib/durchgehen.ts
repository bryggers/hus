/**
 * „Türen durchgehen“ (routes/einstellungen/tueren): was in welchen Abschnitt gehört. Alles, was nach Tür, Fenster oder Tor klingt, steht in
 * der Liste. Bei Rollläden fragt Hus zusätzlich nach der Tür davor. Rein und getestet (tests/durchgehen.test.ts).
 */
import { als_tuer, antrieb_klar, type EinstellungenDaten, type Eintrag } from './einstellungen';

/** Wo Home Assistant selbst „Rollladen“ sagt oder er so heißt, muss niemand hinsehen. */
const ist_sicher = (g: Eintrag) => g.antrieb!.ist === 'rollladen' && antrieb_klar(g.antrieb!);

/** Steht dafür schon etwas anderes da, oder ist es die Tür am Auto oder am Kühlschrank, fehlt nichts. */
const fehlt = (g: Eintrag) => !g.sichtbar && g.verborgen !== 'ersetzt' && g.verborgen !== 'fremd';

export function durchgehen({ geraete, bereiche }: Pick<EinstellungenDaten, 'geraete' | 'bereiche'>) {
	const raum = new Map(bereiche.map((b) => [b.id, b]));
	const wo = (g: Eintrag) => raum.get(g.raum ?? '')?.name ?? '';
	const alle = [...geraete].sort((a, b) => wo(a).localeCompare(wo(b), 'de', { numeric: true }) || a.name.localeCompare(b.name, 'de', { numeric: true }));
	const [kontakte, antriebe, schloesser] = [alle.filter((g) => g.art === 'oeffnung'), alle.filter((g) => g.antrieb), alle.filter((g) => g.art === 'schloss' && g.sichtbar)];
	const [da, weg] = [kontakte.filter((g) => g.sichtbar), kontakte.filter(fehlt)];
	const kontakt = kontakte.some(als_tuer);
	const aussen = da.filter((g) => !g.innen && !g.wohl_innen);

	const tore = antriebe.filter((g) => g.einzelnes_tor && g.sichtbar && (g.tuer || kontakt));
	const am_tor = new Set(tore.flatMap((g) => g.tuer || []));
	const am_schloss = new Set(schloesser.flatMap((g) => g.tuer || []));
	const warum = (g: Eintrag) => (am_tor.has(g.id) ? 'zählt über das Tor trotzdem' : am_schloss.has(g.id) ? 'zählt über das Schloss trotzdem' : g.abgelehnt ? 'hier ausgeblendet' : raum.get(g.raum ?? '')?.sichtbar === false ? 'Raum ausgeblendet' : 'in Home Assistant ausgeblendet');
	const verborgen = [...weg.filter((g) => g.abgelehnt || !g.ohne_klasse), ...antriebe.filter((g) => fehlt(g) && g.antrieb!.ist !== 'markise' && !ist_sicher(g))];
	return {
		/** Home Assistant sagt nicht, was sie sind. Hus zeigt sie erst, wenn es jemand weiß. */
		unklar: weg.filter((g) => !g.abgelehnt && typeof g.ohne_klasse === 'string'),
		/** Und bei so vielen sagt auch der Name nichts. Davon gibt es leicht Hunderte. */
		stumm: weg.filter((g) => !g.abgelehnt && g.ohne_klasse === true).length,
		wohl_innen: da.filter((g) => g.wohl_innen),
		antriebe: antriebe.filter((g) => g.sichtbar && !ist_sicher(g)),
		/** Rollläden, bei denen es feststeht. */
		sicher: antriebe.filter((g) => g.sichtbar && ist_sicher(g)).length,
		rolllaeden: alle.filter((g) => g.art === 'rollladen' && g.sichtbar && !g.nur_lamellen && (g.tuer || kontakt)),
		tore,
		schloesser,
		/** Ein Fenster führt nie in ein anderes Zimmer. Durchzugehen sind nur die Türen. */
		tueren: aussen.filter((g) => g.form !== 'fenster'),
		fenster: aussen.filter((g) => g.form === 'fenster').length,
		innen: da.filter((g) => g.innen),
		/** Kühlschrank, Waschmaschine, Briefkasten: Falls sich Hus dabei irrt, lässt es sich hier umstellen. */
		an_geraeten: kontakte.filter((g) => !g.sichtbar && !g.abgelehnt && g.am_geraet),
		/** Was sonst zählte und es nicht tut, mit dem Grund. */
		verborgen: verborgen.map((g) => ({ g, warum: warum(g), zaehlt: am_schloss.has(g.id) || am_tor.has(g.id) }))
	};
}
