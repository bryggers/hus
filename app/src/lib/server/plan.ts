/**
 * Aus einem Wunsch werden Aktionen für Home Assistant, und zwar nur für Geräte, die Hus zeigt, und nur mit den Handgriffen, die zu
 * ihrer Art gehören. Beliebige Aktionen nimmt es nie entgegen. `planen()` ist rein und getestet (tests/schalten.test.ts). Was
 * davon wann hinausgeht, steht in schalten.ts.
 */
import { gemischt, tuer_offen, ueberschrift } from '#lib/behang';
import { LAENGSTENS } from '#lib/beregnung';
import type { Geraet, Haus } from '#lib/haus';
import { im_raum } from '#lib/haus';
import { pegel } from '#lib/musik';
import { taste_von } from '#lib/fernbedienung';
import { riegel_bleibt } from '#lib/riegel';
import { darf_oeffnen, darf_schalten, type Rolle } from '#lib/rollen';
import { auszumachen, bleibt_oben, fuer_lampen, fuer_viele, im_bereich, kann_dorthin, kann_neigen, kann_ton, lampen_von, mitfahrende, neigende, rolllaeden, zahl_der_tueren, type Auftrag } from '#lib/vorab';
import type { ProtokollArt } from './ereignisse';
import { EingabeFehler } from './fehler';
import { neigen } from './ha/lamellen';
import type { Antrieb } from './haus';
import type { Wieder } from './rueckgaengig';

/**
 * `ziel` leer: Die Aktion nennt ihr Ziel in den Daten. `tor`: Sie gilt einem Tor. Dann zählt jeder Antrieb darin als eins, auch
 * wenn Home Assistant es nur der Gruppe ansieht. `neigung`: Es drehen sich nur die Lamellen, und so weit offen sollen sie danach sein.
 */
export type Ruf = { domain: string; service: string; daten?: Record<string, unknown>; ziel: string[]; tor?: true; neigung?: number };
type FernSuche = (id: string) => { remote: string; eintrag: string | null } | undefined;
export type Vorhaben = {
	rufe: Ruf[];
	/** Öffnet Schloss oder Tor: nur mit Face ID. */
	freigabe: boolean;
	/** Ein Programm darf es auch dann nicht, wenn es ohne Face ID geht. */
	nur_in_hus?: true;
	/** Fürs Protokoll, fertig zum Lesen. `bis_dahin`: solange das Gerät noch nicht selbst meldet, dass es so ist. */
	protokoll?: { art: ProtokollArt; text: string; bis_dahin?: string };
	/** Was Hus dazu sagt, etwa dass ein Rollladen oben bleibt. */
	hinweis?: string;
	/** Was deshalb nicht mitgemacht hat. */
	ausgelassen?: { id: string; name: string; grund: 'tuer_offen' | 'tuer_stumm' | 'stumm' | 'nur_ganz' }[];
	/** Welche Lampen „Rückgängig“ wieder anmacht. */
	an?: string[];
};

/** Welche Lampen in einem Raum zuletzt brannten, damit „an“ nicht den ganzen Raum flutet. */
export const zuletzt_an = new Map<string, string[]>();

export const domain = (id: string) => id.slice(0, id.indexOf('.'));
export const liste = (l: string[]) => (l.length < 2 ? (l[0] ?? '') : `${l.slice(0, -1).join(', ')} und ${l.at(-1)}`);
export const nein = (text: string, status: 400 | 403 | 404 | 503 = 400): never => {
	throw new EingabeFehler(text, status);
};
export const NUR_ZEIGEN = 'Hus zeigt das hier nur an. Ändern lässt es sich unter Einstellungen › Technik.';
export const code_fehlt = (name: string) => `${name} verlangt einen Code. Trag ihn in Home Assistant in den Einstellungen der Entität als „Standardcode“ ein, dann geht es auch hier.`;
const prozent = (w: number | undefined): number => (typeof w === 'number' && Number.isFinite(w) ? Math.round(Math.min(100, Math.max(0, w))) : nein('Wie viel Prozent?'));

const licht_aus = (l: Geraet[]): Ruf[] => (l.length ? [{ domain: 'light', service: 'turn_off', ziel: l.map((g) => g.id) }] : []);
const zahl = (w: number | undefined, bis: number, frage: string): number => (typeof w === 'number' && Number.isFinite(w) && w >= 0 && w <= bis ? w : nein(frage));
/** Eine Lampe oder mehrere auf einmal, je Wert ein Aufruf. `null`: Das kann keine davon. */
function licht_rufe(l: Geraet[], a: Auftrag): Ruf[] | null {
	/** `daten` leer: nur an. `null`: aus. */
	const je = (wen: Geraet[], daten: (g: Geraet) => Record<string, unknown> | null): Ruf[] =>
		[...Map.groupBy(wen, (g) => JSON.stringify(daten(g))).values()].map((x) => {
			const d = daten(x[0]);
			return { domain: 'light', service: d ? 'turn_on' : 'turn_off', ...(d && Object.keys(d).length ? { daten: d } : {}), ziel: x.map((g) => g.id) };
		});
	if (a.was === 'an' || a.was === 'aus') return je(l, () => (a.was === 'an' ? {} : null));
	if (a.was === 'hell') {
		// Was sich nicht dimmen lässt, geht mit den anderen an und aus. Allein ist „30 %“ dafür kein Wunsch.
		if (!l.some((g) => g.dimmbar) && !a.werte) return null;
		const p = new Map(l.map(({ id }) => [id, a.werte?.[id] === true || prozent(a.werte ? (a.werte[id] as number) : a.wert)]));
		return je(l, (g) => (!p.get(g.id) ? null : g.dimmbar && p.get(g.id) !== true ? { brightness_pct: p.get(g.id) } : {}));
	}
	const kann = l.filter((g) => kann_ton(g, a.was));
	if (!kann.length) return null;
	if (a.was === 'weiss') {
		const k = zahl(a.wert, 20_000, 'Welcher Weißton, in Kelvin?');
		return je(kann, (g) => ({ color_temp_kelvin: Math.round(im_bereich(g, k)) }));
	}
	const ton = Math.round(zahl(a.wert, 360, 'Welche Farbe, in Grad?')) % 360;
	return je(kann, () => ({ hs_color: [ton, 100] }));
}
/** Lampen wieder so, wie sie eben brannten, je Helligkeit ein Aufruf. */
export function wieder_an(l: Wieder[]): Ruf[] {
	const stufen = new Map<unknown, Set<string>>();
	for (const { ziel, brightness } of l) stufen.set(brightness, new Set([...(stufen.get(brightness) ?? []), ...ziel]));
	return [...stufen].map(([brightness, ziel]) => ({ domain: 'light', service: 'turn_on', ...(typeof brightness === 'number' ? { daten: { brightness } } : {}), ziel: [...ziel] }));
}

function rollladen(g: Geraet, pos: number, drehen: Drehen): Ruf {
	if (g.nur_lamellen) return lamellen(g, pos, drehen);
	if (pos >= 100) return { domain: 'cover', service: 'open_cover', ziel: [g.id] };
	if (pos <= 0) return { domain: 'cover', service: 'close_cover', ziel: [g.id] };
	return { domain: 'cover', service: 'set_cover_position', daten: { position: pos }, ziel: [g.id] };
}

const lamellen = (g: Geraet, neigung: number, drehen: Drehen): Ruf => ({ domain: 'cover', ...drehen(g.id, neigung), ziel: [g.id], neigung });
const nur_ganz_text = (namen: string[], woran = '') => `${liste(namen)} ${namen.length === 1 ? 'kennt' : 'kennen'} ${woran}nur ganz auf und ganz zu.`;
const BEI_LAMELLEN = 'bei den Lamellen ';

/** Jeder Antrieb für sich: Scheitert es bei einem, halten die anderen trotzdem an. */
const anhalten = (l: Pick<Antrieb, 'id' | 'nur_lamellen'>[], tor?: true): Ruf[] => l.map(({ id, nur_lamellen }) => ({ domain: 'cover', service: nur_lamellen ? 'stop_cover_tilt' : 'stop_cover', ziel: [id], ...(tor ? { tor } : {}) }));

/** Was davon anhalten kann. Kann es keiner, lehnte Home Assistant den Auftrag ab. */
const haltbar = (l: Antrieb[], { lang }: Geraet): Antrieb[] => ((x) => (x.length || !l.length ? x : nein(`${lang} lässt sich unterwegs nicht anhalten.`)))(l.filter((x) => !x.ohne_stopp));

/** Warum beim „Alle zu“ einer oben bleibt. Fährt er noch von vorhin herunter, verspricht der Satz nicht, dass er steht. */
function oben_text(oben: Geraet[], p: number): string | undefined {
	if (!oben.length) return undefined;
	const [eins, unterwegs] = [oben.length === 1, oben.some((g) => g.faehrt === 'zu')];
	const stumm = [...new Set(oben.filter((g) => bleibt_oben(g, p) === 'stumm').map((g) => g.kontakt!.name))];
	const offen = zahl_der_tueren(oben.filter((g) => bleibt_oben(g, p) === 'offen'));
	const name = eins ? oben[0].name : `${oben.length} ${gemischt(oben) ? 'Antriebe' : ueberschrift(oben)}`;
	const bleibt = !unterwegs && !oben.some((g) => g.behang === 'vorhang');
	const wer = `${name} ${bleibt ? (eins ? 'bleibt oben' : 'bleiben oben') : eins ? 'fährt nicht mit' : 'fahren nicht mit'}`;
	const auf = !offen ? '' : offen === 1 && !stumm.length ? 'die Tür steht offen' : !stumm.length ? 'die Türen stehen offen' : offen === 1 ? 'eine Tür steht offen' : `${offen} Türen stehen offen`;
	return `${[wer, auf, stumm.length ? `${liste(stumm)} ${stumm.length === 1 ? 'meldet' : 'melden'} sich nicht` : ''].filter(Boolean).join(', ')}.`;
}

/** Welche Aktion die Lamellen so weit öffnet (ha/lamellen.ts). */
type Drehen = (id: string, neigung: number) => Pick<Ruf, 'service' | 'daten'>;
/** Was `planen` außer dem Haus wissen muss. */
type Umfeld = {
	fern: FernSuche;
	/** Die einzelnen Antriebe hinter einem Tor oder Rollladen. */
	antriebe: (id: string) => Antrieb[];
	drehen: Drehen;
	/** Was „Rückgängig“ zurückholen darf. Es kommt vom Server (rueckgaengig.ts), die Anfrage nennt nur eine Nummer. */
	gemerkt: { id: string; wieder: Wieder[] }[];
	/** Was ein Auftrag für den ganzen Raum auslässt, weil dafür schon etwas Jüngeres gilt. */
	ohne: (id: string) => boolean;
};
/** Ohne Angaben ist jedes Gerät sein eigener Antrieb. */
const allein = (h: Haus): Umfeld => ({
	fern: () => undefined,
	antriebe: (id) => [{ id, name: h.geraete[id].lang, stand: h.geraete[id].vermutet ? 'unklar' : h.geraete[id].stand === 'zu' && !h.geraete[id].faehrt ? 'zu' : 'offen', ohne_stopp: h.geraete[id].ohne_stopp, nur_lamellen: h.geraete[id].nur_lamellen }],
	drehen: (_, neigung) => neigen(undefined, neigung),
	gemerkt: [],
	ohne: () => false
});

function geraet_planen(h: Haus, g: Geraet, a: Auftrag, { fern, antriebe, drehen }: Umfeld): Vorhaben {
	const ruf = (d: string, service: string, daten?: Record<string, unknown>): Ruf[] => [{ domain: d, service, ...(daten ? { daten } : {}), ziel: [g.id] }];
	switch (g.art) {
		case 'licht': {
			const rufe = licht_rufe([g], { ...a, werte: undefined });
			if (rufe) return { rufe, freigabe: false };
			break;
		}
		case 'rollladen':
		case 'markise': {
			if (a.was === 'stopp') return { rufe: anhalten(haltbar(antriebe(g.id), g)), freigabe: false };
			if (a.was === 'neigung' && g.neigbar) {
				const p = prozent(a.wert);
				return kann_neigen(g, p) ? { rufe: [lamellen(g, p, drehen)], freigabe: false } : nein(nur_ganz_text([g.lang], BEI_LAMELLEN));
			}
			if (a.was !== 'pos') break;
			const p = prozent(a.wert);
			if (!kann_dorthin(g, p)) nein(nur_ganz_text([g.lang]));
			if (bleibt_oben(g, p) === 'offen') nein(tuer_offen(g));
			return { rufe: [rollladen(g, p, drehen)], freigabe: false };
		}
		case 'tor': {
			if (g.antrieb_weg) nein('Der Torantrieb meldet sich gerade nicht.');
			if (a.was === 'zu' && g.tuer && g.stand === 'zu' && !g.faehrt) nein(`${g.lang} ist schon zu.`);
			if (a.was === 'auf') return { rufe: [{ ...ruf('cover', 'open_cover')[0], tor: true }], freigabe: true, protokoll: { art: 'geoeffnet', text: `${g.lang} geöffnet`, bis_dahin: `${g.lang}: Öffnen angefordert` } };
			if (a.was !== 'zu' && a.was !== 'stopp') break;
			// Nur an Antriebe, die offen sind: Manche kennen nur einen Impuls und führen sonst auf. In einer Gruppe zählt jeder für sich. Von einem, der sich nicht zurückmeldet, weiß es niemand: Dann öffnet auch „Zu“ vielleicht, und es geht nur mit Face ID.
			const l = antriebe(g.id);
			const [offen, stumm] = [l.filter((x) => x.stand === 'offen' || x.stand === 'unklar'), l.filter((x) => x.stand === 'stumm')];
			const unklar = !!g.impuls || (!!g.tuer && !!g.vermutet) || offen.some((x) => x.stand === 'unklar');
			const dazu = stumm.length ? { hinweis: `${liste(stumm.map((x) => x.name))} ${stumm.length === 1 ? 'meldet' : 'melden'} sich nicht.`, ausgelassen: stumm.map(({ id, name }) => ({ id, name, grund: 'stumm' as const })) } : {};
			if (!offen.length) nein(dazu.hinweis ?? `${g.lang} ist schon zu.`);
			if (a.was === 'stopp') return { rufe: anhalten(haltbar(offen, g), true), freigabe: false, ...(unklar ? { nur_in_hus: true as const } : {}), protokoll: { art: 'angehalten', text: `${g.lang} angehalten`, bis_dahin: `${g.lang}: Stopp angefordert` }, ...dazu };
			return { rufe: [{ domain: 'cover', service: 'close_cover', ziel: offen.map((x) => x.id), tor: true }], freigabe: unklar, protokoll: { art: 'geschlossen', text: `${g.lang} geschlossen`, bis_dahin: `${g.lang}: Schließen angefordert` }, ...dazu };
		}
		case 'schloss':
			if (g.code_fehlt && ['ab', 'auf', 'oeffnen'].includes(a.was)) nein(code_fehlt(g.lang));
			if (a.was === 'ab') {
				// Sonst fährt der Riegel ins Leere und das Schloss hält sich für zu.
				const grund = riegel_bleibt(g);
				if (grund) nein(grund);
				return { rufe: ruf('lock', 'lock'), freigabe: !!g.vermutet, protokoll: { art: 'abgeschlossen', text: `${g.lang} abgeschlossen`, bis_dahin: `${g.lang}: Abschließen angefordert` } };
			}
			if (a.was === 'auf') return { rufe: ruf('lock', 'unlock'), freigabe: true, protokoll: { art: 'aufgeschlossen', text: `${g.lang} aufgeschlossen`, bis_dahin: `${g.lang}: Aufschließen angefordert` } };
			// Zieht auch die Falle: Danach lässt sich die Tür ohne Schlüssel aufdrücken.
			if (a.was === 'oeffnen' && g.falle) return { rufe: ruf('lock', 'open'), freigabe: true, protokoll: { art: 'geoeffnet', text: `${g.lang} geöffnet`, bis_dahin: `${g.lang}: Öffnen angefordert` } };
			break;
		case 'klima': {
			const s = g.schritt ?? 0.5;
			const stufe = (w: unknown) => (typeof w === 'number' && Number.isFinite(w) ? Math.min(g.max ?? 30, Math.max(g.min ?? 5, Math.round(w / s) * s)) : null);
			if (a.was === 'soll') {
				const temperature = stufe(a.wert);
				if (temperature !== null) return { rufe: ruf('climate', 'set_temperature', { temperature }), freigabe: false };
			}
			if (a.was === 'spanne' && g.spanne) {
				// Home Assistant nimmt beide nur zusammen.
				const [von, bis] = [stufe(a.werte?.von), stufe(a.werte?.bis)];
				if (von !== null && bis !== null && von <= bis) return { rufe: ruf('climate', 'set_temperature', { target_temp_low: von, target_temp_high: bis }), freigabe: false };
			}
			if ((a.was === 'an' && !g.ohne_an) || (a.was === 'aus' && !g.ohne_aus)) return { rufe: ruf('climate', a.was === 'an' ? 'turn_on' : 'turn_off'), freigabe: false };
			break;
		}
		case 'schalter':
			if (a.was === 'an' || a.was === 'aus') return { rufe: ruf('homeassistant', a.was === 'an' ? 'turn_on' : 'turn_off'), freigabe: !!g.freigabe, ...(g.zweck || g.freigabe ? { protokoll: a.was === 'an' ? { art: 'eingeschaltet', text: `${g.lang} eingeschaltet` } : { art: 'ausgeschaltet', text: `${g.lang} ausgeschaltet` } } : {}) };
			break;
		case 'ventil': {
			if (a.was === 'stopp') return { rufe: ruf('valve', 'close_valve'), freigabe: false, protokoll: { art: 'ausgeschaltet', text: `Beregnung ${g.lang} gestoppt` } };
			if (a.was !== 'giessen') break;
			// Ohne Dauer bliebe es offen, bis jemand daran denkt, bei Gardena eine Stunde.
			if (!g.dosiert) nein(`${g.lang} lässt sich hier nur schließen: Hus kann diesem Ventil nicht sagen, wie lange es offen bleiben soll.`);
			if (!Number.isInteger(a.wert) || a.wert! < 1 || a.wert! > LAENGSTENS) nein(`Wie lange? Es gehen 1 bis ${LAENGSTENS} Minuten.`);
			return { rufe: ruf('gardena_smart_system', 'valve_open', { duration: a.wert! * 60 }), freigabe: false, protokoll: { art: 'eingeschaltet', text: `Beregnung ${g.lang} gestartet, ${a.wert} ${a.wert === 1 ? 'Minute' : 'Minuten'}` } };
		}
		case 'homepod': {
			const m = g.musik;
			const taste = m?.tasten.find((t) => t === a.was);
			if (!m || !taste) break;
			// Das Ziel und die Lautstärke kommen immer aus der letzten Meldung des Geräts.
			const ziel = [m.quelle ?? g.id];
			if (taste === 'leiser' || taste === 'lauter') {
				if (m.lautstaerke === undefined) break;
				const volume_level = pegel(m.lautstaerke, taste) / 100;
				return { rufe: [{ domain: 'media_player', service: 'volume_set', ziel, daten: { volume_level } }], freigabe: false };
			}
			const service = { pause: 'media_pause', fortsetzen: 'media_play', voriger: 'media_previous_track', naechster: 'media_next_track' }[taste];
			return { rufe: [{ domain: 'media_player', service, ziel }], freigabe: false };
		}
		case 'tv': {
			if (a.was === 'an' && g.ohne_an) nein(`${g.lang} lässt sich in Home Assistant nicht einschalten.`);
			if (a.was === 'aus' && g.ohne_aus) nein(`${g.lang} lässt sich in Home Assistant nicht ausschalten.`);
			if (a.was === 'an' || a.was === 'aus') return { rufe: ruf('media_player', a.was === 'an' ? 'turn_on' : 'turn_off'), freigabe: false };
			if (a.was === 'app' && a.text && g.apps?.includes(a.text)) return { rufe: ruf('media_player', 'select_source', { source: a.text }), freigabe: false };
			const f = fern(g.id);
			const taste = a.was === 'taste' ? taste_von(a.text) : undefined;
			// `delay_secs` 0: Sonst wartet Home Assistant nach jeder Taste 0,4 Sekunden.
			if (f && taste) return { rufe: [{ domain: 'remote', service: 'send_command', daten: { command: [taste.befehl], delay_secs: 0, ...(taste.halten ? { hold_secs: 1 } : {}) }, ziel: [f.remote] }], freigabe: false };
			if (f?.eintrag && a.was === 'text' && g.tippt && typeof a.text === 'string') {
				// Ganze Zeichen: Ein halbes nimmt Home Assistant nicht an und legt auf.
				const text = [...a.text.toWellFormed()].slice(0, 200).join('');
				return { rufe: [{ domain: 'apple_tv', service: text ? 'set_keyboard_text' : 'clear_keyboard_text', daten: { config_entry_id: f.eintrag, ...(text ? { text } : {}) }, ziel: [] }], freigabe: false };
			}
			break;
		}
		case 'sauger':
			if ((a.was === 'start' && !g.ohne_an) || (a.was === 'heim' && !g.ohne_heim)) return { rufe: ruf('vacuum', a.was === 'start' ? 'start' : 'return_to_base'), freigabe: false };
			break;
		case 'szene':
			if (a.was === 'an') return { rufe: domain(g.id) === 'script' ? ruf('script', 'turn_on') : ruf('scene', 'turn_on'), freigabe: !!g.freigabe, ...(g.freigabe ? { protokoll: { art: 'ablauf', text: `${g.lang} gestartet` } } : {}) };
			break;
	}
	return nein(`Das geht bei ${g.lang} nicht.`);
}

export function planen(h: Haus, rolle: Rolle, a: Auftrag, angaben: Partial<Umfeld> = {}): Vorhaben {
	const umfeld = { ...allein(h), ...angaben };
	const { antriebe, drehen, gemerkt, ohne } = umfeld;
	// Ein Bildschirm hat keine allgemeinen Rechte. Seine einzelnen Freigaben prüft anzeige_auftrag vor der Planung.
	if (rolle === 'anzeige') nein('Ein Bildschirm schaltet nichts.', 403);
	if (fuer_lampen(a)) {
		// Eine Lampe, die es nicht mehr gibt oder die Hus nicht zeigt, bleibt außen vor.
		const da = [...new Set(lampen_von(a))].flatMap((id) => (Object.hasOwn(h.geraete, id) && h.geraete[id].art === 'licht' ? [h.geraete[id]] : []));
		if (!da.length) nein('Diese Lampen kennt Hus nicht.', 404);
		const l = da.filter((g) => !g.weg);
		if (!l.length) nein(`${liste(da.map((g) => g.lang))} ${da.length > 1 ? 'melden' : 'meldet'} sich gerade nicht.`);
		if (!licht_rufe(l, a)) nein('Das geht bei diesen Lampen nicht.');
		// Gilt für die einzige, die es könnte, schon etwas Jüngeres, ist nichts mehr zu tun.
		return { rufe: licht_rufe(l.filter((g) => !ohne(g.id)), a) ?? [], freigabe: false };
	}
	if (fuer_viele(a)) {
		const raum = a.id === 'haus' ? undefined : a.id.slice(5);
		if (raum !== undefined && !h.raeume.some((r) => r.id === raum)) nein('Diesen Raum gibt es nicht.', 404);
		const dabei = (l: Geraet[]) => l.filter((g) => !ohne(g.id));
		if (a.was === 'licht_aus') return { rufe: licht_aus(dabei(auszumachen(h, a))), freigabe: false };
		if (a.was === 'licht_an' && raum !== undefined) {
			const alle = dabei(im_raum(h, raum, 'licht')).filter((g) => !g.weg);
			const vorher = alle.filter((g) => zuletzt_an.get(raum)?.includes(g.id));
			const l = vorher.length ? vorher : alle;
			if (!l.length) nein('Hier gibt es kein Licht, das sich meldet.');
			return { rufe: [{ domain: 'light', service: 'turn_on', ziel: l.map((g) => g.id) }], freigabe: false };
		}
		if (a.was === 'licht_zurueck') {
			const l = gemerkt.filter(({ id }) => Object.hasOwn(h.geraete, id) && h.geraete[id].art === 'licht' && !h.geraete[id].weg && !ohne(id));
			if (!l.length) nein('Das lässt sich nicht mehr zurückholen.', 404);
			return { rufe: wieder_an(l.flatMap((x) => x.wieder)), freigabe: false, an: l.map((x) => x.id) };
		}
		if (a.was === 'pos') {
			const p = prozent(a.wert);
			const alle = dabei(rolllaeden(h, a));
			const oben = alle.filter((g) => !g.weg && bleibt_oben(g, p));
			const nur_ganz = alle.filter((g) => !g.weg && !oben.includes(g) && !kann_dorthin(g, p));
			const ausgelassen = [
				...oben.map((g) => ({ id: g.id, name: g.lang, grund: bleibt_oben(g, p) === 'offen' ? ('tuer_offen' as const) : ('tuer_stumm' as const) })),
				...nur_ganz.map((g) => ({ id: g.id, name: g.lang, grund: 'nur_ganz' as const })),
				...alle.filter((g) => g.weg).map((g) => ({ id: g.id, name: g.lang, grund: 'stumm' as const }))
			];
			const hinweis = oben_text(oben, p) ?? (nur_ganz.length ? nur_ganz_text(nur_ganz.map((g) => g.name)) : undefined);
			return { rufe: dabei(mitfahrende(h, { ...a, wert: p })).map((g) => rollladen(g, p, drehen)), freigabe: false, hinweis, ausgelassen };
		}
		if (a.was === 'neigung') {
			const p = prozent(a.wert);
			const alle = rolllaeden(h, a).filter((g) => g.neigbar);
			if (!alle.length) nein('Hier gibt es keine Lamellen, die sich stellen lassen.');
			const fehlen = dabei(alle).filter((g) => g.weg || !kann_neigen(g, p));
			const nur_ganz = fehlen.filter((g) => !g.weg);
			return {
				rufe: dabei(neigende(h, { ...a, wert: p })).map((g) => lamellen(g, p, drehen)),
				freigabe: false,
				...(nur_ganz.length ? { hinweis: nur_ganz_text(nur_ganz.map((g) => g.name), BEI_LAMELLEN) } : {}),
				ausgelassen: fehlen.map((g) => ({ id: g.id, name: g.lang, grund: g.weg ? ('stumm' as const) : ('nur_ganz' as const) }))
			};
		}
		if (a.was === 'stopp') {
			const l = rolllaeden(h, a).filter((g) => !g.weg);
			const weiter = l.filter((g) => ohne(g.id) && g.faehrt);
			return { rufe: anhalten(dabei(l).flatMap((g) => antriebe(g.id)).filter((x) => !x.ohne_stopp)), freigabe: false, ...(weiter.length ? { hinweis: `${liste(weiter.map((g) => g.name))} ${weiter.length === 1 ? 'fährt' : 'fahren'} weiter, dafür gilt etwas Neueres.` } : {}) };
		}
		return nein('Das geht hier nicht.');
	}
	const g = Object.hasOwn(h.geraete, a.id) ? h.geraete[a.id] : nein('Dieses Gerät kennt Hus nicht.', 404);
	if (!darf_schalten(rolle, g.art, [])) nein('Das dürfen nur die Erwachsenen.');
	if (!darf_schalten(rolle, g.art, h.nur_zeigen)) nein(NUR_ZEIGEN);
	// Für „Stopp“ heißt das nicht, dass nichts fährt: Kommt der Antrieb wieder, muss es noch gehen (lib/live.svelte.ts › Ohne).
	if (g.weg && g.art !== 'szene') nein(`${g.fehlt ? liste(g.fehlt) : g.lang} ${(g.fehlt?.length ?? 1) > 1 ? 'melden' : 'meldet'} sich gerade nicht.`, a.was === 'stopp' ? 503 : 400);
	const v = geraet_planen(h, g, a, umfeld);
	if (v.freigabe && !darf_oeffnen(rolle, h.nur_zeigen)) nein(rolle === 'alles' ? NUR_ZEIGEN : 'Das dürfen nur die Erwachsenen.');
	return v;
}
