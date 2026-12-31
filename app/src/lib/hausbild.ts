/**
 * Was in einem Zimmer los ist, für den Grundriss (components/Blatt.svelte) und die
 * Liste unter Räume. Rein und getestet; die Zimmer selbst kommen aus lib/grundriss.ts.
 */
import { musik_im_raum } from './musik';
import { ueberschrift } from './behang';
import { bildschirme } from './bildschirm';
import { auffaellig, im_raum, ist_tor, leuchten, licht_text, lichter_an, oeffnung_symbol, offene, von_art, type Geraet, type Haus, type Raum } from './haus';
import { tut, type Teil } from './jetzt';
import { dazu_lamellen } from './lamellen';
import { ist_unterwegs, was_er_tut } from './maeher';
import { anschlagende, im_raum_text, MELDER } from './melder';
import { faellt_auf, was_er_macht } from './sauger';
import type { Symbolname } from './symbole';

export const grad = (t: number, stellen = 1) => `${t.toLocaleString('de-DE', { minimumFractionDigits: stellen, maximumFractionDigits: stellen })}°`;

/** Ein Ziel, ohne Nachkomma, wo keins ist. */
export const ziel = (t: number) => grad(t, t % 1 ? 1 : 0);

export type Raumstand = {
	licht: boolean;
	stufe: 0 | 1 | 2 | 3;
	/** Unter dem Namen: „Tor offen“, „gekippt“, sonst die Temperatur. */
	text: string;
	/** Der Text handelt von einer Tür, einem Tor oder Fenster. */
	zugang: boolean;
	offen: { symbol: string } | null;
	/** Rauch, Wasser: das Wichtigste, was gerade gemeldet wird. */
	alarm: Symbolname | null;
	/** Symbole der Geräte, die laufen. */
	laufend: string[];
	/** Alles in einem Satz, für VoiceOver: „Wohnzimmer, 3 Lichter an, Fenster offen, 21,5 Grad“. */
	vorlesen: string;
};

/** Was an einem Schalter hängt und gerade arbeitet, etwa eine Pumpe. */
const an_schaltern = (h: Haus, raum: string) => im_raum(h, raum, 'schalter').filter((g) => g.laeuft && !g.weg && !g.leise);

const alarm_in = (h: Haus, raum: string) => anschlagende(h).filter((g) => g.raum === raum);

const TOR_OFFEN = 'Tor offen';
const TOR_ZU = 'Tor zu';

/** `geprueft`: Weiß Hus gerade, was offen und zu ist (lib/live.svelte.ts)? */
export function raum_stand(h: Haus, r: Raum, geprueft = true, musik_aktuell = true): Raumstand {
	const licht = lichter_an(h, r.id).length > 0;
	const auf = auffaellig(h).filter((g) => g.raum === r.id);
	const tore = im_raum(h, r.id, 'tor').filter(ist_tor);
	const erstes = auf[0];
	const wort = erstes ? (ist_tor(erstes) ? TOR_OFFEN : erstes.stand!) : tore.length && tore.every((g) => g.stand === 'zu') ? TOR_ZU : null;
	const roboter = [...im_raum(h, r.id, 'maeher').filter(ist_unterwegs).map((g) => ({ g, tut: was_er_tut(g) })), ...im_raum(h, r.id, 'sauger').filter(faellt_auf).map((g) => ({ g, tut: was_er_macht(g) }))];
	const alarm = alarm_in(h, r.id);
	const musik = musik_aktuell && musik_im_raum(h, r.id).length > 0;
	const tv = im_raum(h, r.id, 'tv').filter((g) => g.an && !g.weg);
	/** Von denen nur der Schein im Plan liegt. */
	const schirme = bildschirme(h.grundriss).flatMap((id) => h.geraete[id] ?? []).filter((g) => g.raum === r.id && g.art !== 'tv' && g.an && !g.weg);
	// Ein Stromausfall ist nie leise.
	const maschinen = [...von_art(h, 'maschine').filter((g) => g.raum === r.id && g.an && !g.weg && (!g.leise || g.symbol === 'usv')), ...an_schaltern(h, r.id)];
	const lampen = im_raum(h, r.id, 'licht');
	const an = lichter_an(h, r.id).length;
	const offen = offene(h).filter((g) => g.raum === r.id);
	const zugaenge = !geprueft
		? im_raum(h, r.id, 'tor', 'schloss', 'oeffnung').length
			? ['Türen und Fenster werden geprüft']
			: []
		: [...offen.map((g) => `${g.name} ${g.stand}`), wort === TOR_ZU ? TOR_ZU : ''];
	return {
		licht,
		stufe: leuchten(im_raum(h, r.id, 'licht')),
		text: wort ?? (r.temperatur !== null ? grad(r.temperatur) : ''),
		zugang: wort !== null,
		offen: erstes ? { symbol: oeffnung_symbol(erstes) } : null,
		alarm: alarm.length ? MELDER[alarm[0].melder!].symbol : null,
		laufend: [...maschinen.map((g) => g.symbol), ...(tv.length ? ['fernseher'] : []), ...roboter.map((x) => x.g.symbol)],
		vorlesen: [r.name, ...alarm.map(im_raum_text), an > 1 ? `${an} Lichter an` : licht_text(lampen), ...zugaenge, r.temperatur !== null ? `${grad(r.temperatur)} Grad`.replace('°', '') : '', ...maschinen.map((g) => `${g.name} ${tut(g)}`), tv.length ? 'Fernseher an' : '', musik ? 'Musik läuft' : '', ...schirme.map((g) => `${g.name} an`), ...roboter.map((x) => `${x.g.name} ${x.tut}`)].filter(Boolean).join(', ')
	};
}

/* ------------------------------------------------------------------ */
/* Die Liste unter Räume                                                */
/* ------------------------------------------------------------------ */

/** „Rollläden offen“, „Rollladen zu“, „Rollläden teils zu“, „Rollladen zu, Lamellen offen“. Sagt einer nicht, wie weit er offen ist, bleibt es für alle ungesagt. */
export function rollladen_text(l: Geraet[]): string | null {
	const da = l.filter((g) => !g.weg);
	if (!da.length || da.some((g) => typeof g.pos !== 'number')) return null;
	const wort = ueberschrift(da);
	if (da.every((g) => g.pos! >= 97)) return `${wort} offen`;
	if (da.every((g) => g.pos! <= 3)) return `${wort} zu${dazu_lamellen(da)}`;
	return da.length === 1 ? `${wort} ${da[0].pos}\u00a0%` : `${wort} teils zu`;
}

/** Die Zeile unter einem Raum in der Liste: „22,5°, Rollläden offen“. */
export function raum_zeile(h: Haus, r: Raum, musik_aktuell = true): Teil[] {
	const l: Teil[] = alarm_in(h, r.id).map((g) => ({ text: im_raum_text(g), art: 'alarm' }));
	for (const g of auffaellig(h).filter((x) => x.raum === r.id).slice(0, 2)) l.push({ text: `${g.name} ${g.stand}`, art: 'offen' });
	if (r.temperatur !== null) l.push({ text: grad(r.temperatur) });
	const klima = im_raum(h, r.id, 'klima').find((g) => !g.weg && g.an && (typeof g.soll === 'number' || g.spanne));
	if (klima) l.push({ text: `Ziel ${(typeof klima.soll === 'number' ? [klima.soll] : klima.spanne!).map((t) => ziel(t).slice(0, -1)).join(' bis ')}°` });
	const rollladen = rollladen_text(im_raum(h, r.id, 'rollladen'));
	if (rollladen) l.push({ text: rollladen });
	for (const g of im_raum(h, r.id, 'markise').filter((x) => !x.weg && (x.pos ?? 0) > 2)) l.push({ text: `${g.name} ausgefahren` });
	for (const g of [...von_art(h, 'maschine').filter((x) => x.raum === r.id && x.an && !x.weg), ...an_schaltern(h, r.id)]) l.push({ text: `${g.name} ${tut(g)}` });
	if (musik_aktuell && musik_im_raum(h, r.id).length) l.push({ text: 'Musik läuft' });
	for (const g of im_raum(h, r.id, 'tv').filter((x) => x.an)) l.push({ text: `${g.name} an` });
	for (const g of im_raum(h, r.id, 'maeher').filter(ist_unterwegs)) l.push({ text: `${g.name} ${was_er_tut(g)}`, ...(g.stoerung ? { art: 'offen' as const } : {}) });
	for (const g of im_raum(h, r.id, 'sauger').filter(faellt_auf)) l.push({ text: `${g.name} ${was_er_macht(g)}`, ...(g.stoerung ? { art: 'offen' as const } : {}) });
	return l;
}
