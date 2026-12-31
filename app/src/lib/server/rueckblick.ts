/**
 * Ein Tag aus dem Verlauf von Home Assistant, in der Sprache von Hus (lib/rueckblick.ts). Nur für
 * Erwachsene: Er sagt, wann jemand zu Hause war, wenn auch nie, wer.
 */
import { in_watt } from '#lib/einheit';
import { im_film, stand_um, TAGE, type Geraetestand, type Spur, type Tagesfilm } from '#lib/rueckblick';
import type { Geraet } from '#lib/haus';
import { blick, STEHT_S } from '#lib/sonne';
import { tag_beginn, tag_plus, tag_schluessel } from '#lib/zeit';
import { strom_von, verlauf_aus_strom } from './durchgaenge';
import { EingabeFehler } from './fehler';
import { deuten, mit_torkontakt, type Def, type HaZustand } from './ha/modell';
import { einheit_von, fuer_den_rueckblick, noetig } from './haus';
import { meldung } from './leuchten';
import { grund } from './log';
import { schlange } from './schlange';

type Roh = { s: string; a?: Record<string, unknown>; lu: number; lc?: number };

const TAKT_S = 300;
/** So lange kann eine Maschine an Mitternacht schon gelaufen sein. */
const DAVOR_S = 6 * 3600;
const FRIST_MS = 30_000;

/** Nur, was man im Plan sieht. */
const sichtbar = ({ art, an, hell, pos, neigung, stand, faehrt, zu, weg }: Geraet): Geraetestand =>
	art === 'licht' ? { an, hell, weg } : art === 'rollladen' ? { pos, ...(neigung === undefined ? {} : { neigung }), weg } : art === 'tor' ? { stand, faehrt, weg } : art === 'oeffnung' ? { stand, weg } : art === 'schloss' ? { zu, weg } : { an, weg };

/** Home Assistant nennt die Attribute nur, wenn sich eins ändert. Gleiches hintereinander zählt einmal. `immer`: was dort nie steht und immer gilt. */
function spur<T>(l: Roh[], von: number, als: (z: HaZustand) => T, immer: Record<string, unknown> = {}): Spur<T> {
	const r: Spur<T> = [];
	let attribute = immer;
	let davor = '';
	for (const z of l) {
		attribute = { ...attribute, ...z.a };
		const x = als({ state: z.s, attributes: attribute, seit: 0 });
		const jetzt = JSON.stringify(x);
		if (jetzt === davor) continue;
		davor = jetzt;
		r.push([Math.max(von, Math.round(z.lu)), x]);
	}
	return r;
}

/** Der Mittelwert über die Zeit, nicht über die Meldungen. Ein Wert, der stehen blieb, zählt irgendwann nicht mehr. */
function mittel(l: Roh[], a: number, b: number): number | null {
	let [summe, dauer] = [0, 0];
	l.forEach((z, i) => {
		const wert = z.s === '' ? NaN : Number(z.s);
		const [von, bis] = [Math.max(a, z.lu), Math.min(b, l[i + 1]?.lu ?? b, (z.lc ?? z.lu) + STEHT_S)];
		if (bis <= von || !Number.isFinite(wert)) return;
		[summe, dauer] = [summe + wert * (bis - von), dauer + bis - von];
	});
	return dauer ? summe / dauer : null;
}

/** Am Handsender ändert sich nur der Kontakt. In den Film kommt allein der Stand des Tors, auch bei ausgeblendetem Kontakt. */
function tor_spur(d: Def, kontakte: string[], verlauf: Record<string, Roh[]>, von: number): Spur<Geraetestand> {
	const spuren = new Map([d.id, ...kontakte].map((id) => [id, spur(verlauf[id] ?? [], von, (z) => z)]));
	const zeiten = new Set([...spuren.values()].flatMap((l) => l.map(([um]) => um)));
	const film: Spur<Geraetestand> = [];
	for (const um of [...zeiten].sort((a, b) => a - b)) {
		const get = (id: string) => stand_um(spuren.get(id), um);
		const g = mit_torkontakt(deuten(d, get(d.id)), d.kontakte!, { get }, (id) => id, um);
		const vorher = film.at(-1)?.[1];
		if (!vorher || vorher.weg !== g.weg || vorher.stand !== g.stand || vorher.faehrt !== g.faehrt) film.push([um, sichtbar(g)]);
	}
	return film;
}

async function lesen(tag: string, jetzt: number): Promise<Tagesfilm> {
	const { geraete, lampen, personen, sonne, wetter, grundriss, ort, immer, torkontakte } = fuer_den_rueckblick();
	const himmel = grundriss?.himmel;
	const [von, ende] = [tag_beginn(tag), tag_beginn(tag_plus(tag, 1))];
	const bis = Math.min(ende, jetzt);
	const gezeigt = geraete.filter(im_film(grundriss));
	const tore = new Map(gezeigt.filter((d) => d.art === 'tor' && d.kontakte).map((d) => [d.id, torkontakte(d.id)]));
	const ids = [...new Set([...gezeigt.map((d) => d.id), ...[...tore.values()].flat(), ...lampen, ...personen, ...sonne, ...(wetter ? [wetter] : [])])];
	const r = await noetig().frage<Record<string, Roh[]>>({ type: 'history/history_during_period', start_time: new Date(von * 1000).toISOString(), end_time: new Date(bis * 1000).toISOString(), entity_ids: ids, minimal_response: false, no_attributes: false, significant_changes_only: false }, FRIST_MS);

	const maschinen = gezeigt.flatMap((d) => ((strom) => (strom ? [{ d, strom }] : []))(strom_von(d)));
	const watt_von = maschinen.length
		? await noetig().frage<Record<string, Roh[]>>({ type: 'history/history_during_period', start_time: new Date((von - DAVOR_S) * 1000).toISOString(), end_time: new Date(bis * 1000).toISOString(), entity_ids: maschinen.map((m) => m.strom.entity), minimal_response: true, no_attributes: true, significant_changes_only: false }, FRIST_MS)
		: {};
	for (const { d, strom } of maschinen) {
		const gelaufen = verlauf_aus_strom(strom, watt_von[strom.entity] ?? [], bis);
		if (gelaufen) r[d.id] = gelaufen;
	}

	const film: Tagesfilm = { tag, von, ende, bis, geraete: {}, leuchten: {}, takt: TAKT_S, himmel: [], sonne: [], da: [] };
	for (const d of gezeigt) {
		const kontakte = tore.get(d.id);
		if (kontakte) film.geraete[d.id] = tor_spur(d, kontakte, r, von);
		else if (r[d.id]?.length) film.geraete[d.id] = spur(r[d.id], von, (z) => sichtbar(deuten(d, z)), d.art === 'rollladen' ? immer(d.id) : {});
	}
	for (const id of lampen) if (r[id]?.length) film.leuchten[id] = spur(r[id], von, (z) => { const { an, hell, weg } = meldung(id, z); return { an, hell, weg }; });

	// Wer da war, bleibt hier: Hinaus geht nur, ob jemand da war. Weiß Home Assistant es von einem nicht, heißt es auch nicht „keiner“.
	const wer = personen.map((id) => spur(r[id] ?? [], von, (z) => (z.state === 'unavailable' || z.state === 'unknown' ? null : z.state === 'home')));
	const zeiten = [...new Set([von, ...wer.flatMap((l) => l.map(([t]) => t))])].sort((a, b) => a - b);
	for (const t of zeiten) {
		const alle = wer.map((l) => stand_um(l, t) ?? null);
		const da = alle.includes(true) ? true : !alle.length || alle.includes(null) ? null : false;
		if (film.da.at(-1)?.[1] !== da || !film.da.length) film.da.push([t, da]);
	}

	for (let t = von; t < bis; t += TAKT_S) {
		const daecher = sonne.flatMap((id) => {
			const [n, je] = [mittel(r[id] ?? [], t, Math.min(bis, t + TAKT_S)), in_watt(einheit_von(id))];
			return n === null || je === null ? [] : [n * je];
		});
		const watt = daecher.length ? daecher.reduce((a, b) => a + b) : null;
		film.sonne.push(watt === null ? null : Math.round(watt));
		const dann = (r[wetter ?? ''] ?? []).filter((z) => z.lu <= t).at(-1)?.s ?? null;
		const s = himmel && ort ? blick((t + TAKT_S / 2) * 1000, ort, himmel, watt, dann, null).himmel : null;
		film.himmel.push(s && [s.azimut, s.hoehe, s.scheint]);
	}
	return film;
}

/** Fertige Filme. Ein vergangener Tag ändert sich nicht mehr, der heutige alle paar Sekunden. */
const gemerkt = new Map<string, { bau_nr: number; film: Tagesfilm }>();
const FRISCH_S = 60;
const SPEICHER = 3;
/** Was gerade gelesen wird. Fragen zwei nach demselben Tag, lesen beide mit. */
const unterwegs = new Map<string, Promise<Tagesfilm>>();
/** Immer nur einen Tag auf einmal: Für Home Assistant ist jeder eine große Frage. */
const nacheinander = schlange();

/** `versuche`: Baut jemand um, während gelesen wird, passt der Film nicht mehr zu den Räumen auf der Seite. Dann noch einmal. */
export async function rueckblick(tag: string, jetzt = Math.floor(Date.now() / 1000), versuche = 3): Promise<Tagesfilm> {
	const heute = tag_schluessel(new Date(jetzt * 1000));
	if (!/^\d{4}-\d\d-\d\d$/.test(tag) || tag_plus(tag, 0) !== tag || tag > heute || tag < tag_plus(heute, -TAGE)) throw new EingabeFehler('Diesen Tag kennt Hus nicht.', 404);
	const { bau_nr } = fuer_den_rueckblick();
	const da = gemerkt.get(tag);
	// Umgebaute Räume, andere Lampen oder ein anderes Home Assistant: Dann gilt nichts davon mehr.
	if (da?.bau_nr === bau_nr && (da.film.bis === da.film.ende || (tag === heute && jetzt - da.film.bis < FRISCH_S))) return da.film;
	const schluessel = `${bau_nr} ${tag}`;
	const passend = async (film: Promise<Tagesfilm>) => {
		const f = await film;
		return fuer_den_rueckblick().bau_nr === bau_nr || versuche <= 1 ? f : rueckblick(tag, jetzt, versuche - 1);
	};
	const schon = unterwegs.get(schluessel);
	if (schon) return passend(schon);
	const film = nacheinander(() => lesen(tag, jetzt))
		.then((f) => {
			gemerkt.delete(tag);
			if (fuer_den_rueckblick().bau_nr === bau_nr) gemerkt.set(tag, { bau_nr, film: f });
			while (gemerkt.size > SPEICHER) gemerkt.delete(gemerkt.keys().next().value!);
			return f;
		})
		.catch((e) => {
			// Was Home Assistant dazu sagt, kann eine Person nennen. Es bleibt im Log.
			console.warn(`Hus: Rückblick auf ${tag} nicht gelesen:`, grund(e));
			throw new EingabeFehler('Home Assistant hat diesen Tag nicht geliefert.', 502);
		})
		.finally(() => unterwegs.delete(schluessel));
	unterwegs.set(schluessel, film);
	return passend(film);
}
