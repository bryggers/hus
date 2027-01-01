/**
 * Wer gerade nicht zu Hause ist, für die Wand. Das sieht dort jeder, der davorsteht. Deshalb gibt es das nur für Personen,
 * die der Haushalt dafür einträgt (docs/einrichtung.md › unterwegs), und ohne ihren Namen: Hinaus gehen Bild, Ort und seit wann.
 *
 * Alles kommt aus dem Verlauf und nicht aus dem letzten Zustand. Der gilt nach einem Neustart von Home Assistant „seit eben“.
 */
import { createHmac, randomBytes } from 'node:crypto';
import type { Unterwegs } from '#lib/wand';
import { aufenthalt } from '#lib/unterwegs';
import { gemerkt } from './abruf';
import { EingabeFehler } from './fehler';
import { ha_holen } from './ha/leitung';
import { haus, noetig, unterwegs_eingetragen } from './haus';
import { grund } from './log';
import { bildweg } from './unterwegsplan';

/** So weit zurück liest Hus. Länger hebt Home Assistant den Verlauf üblicherweise nicht auf. */
const RUECKBLICK_S = 10 * 86_400;
/** So lange wartet die Wand darauf. Uhr, Müll und Wetter sollen nicht an einem trägen Verlauf hängen. */
const GEDULD_MS = 1000;

type Verlauf = Record<string, { s: string; lu: number }[]>;

export async function unterwegs(jetzt = new Date()): Promise<Unterwegs[]> {
	const { plan, von } = unterwegs_eingetragen();
	if (!plan || haus().leitung !== 'ja') return [];
	const ids = plan.personen.map((p) => p.entity);
	const frage = gemerkt(
		`unterwegs:${ids.join()}`,
		() => noetig().frage<Verlauf>({ type: 'history/history_during_period', start_time: new Date(jetzt.getTime() - RUECKBLICK_S * 1000).toISOString(), end_time: jetzt.toISOString(), entity_ids: ids, minimal_response: true, no_attributes: true }, 30_000),
		20_000
	).catch((e) => (console.warn('Hus: Wer unterwegs ist, war nicht zu lesen:', grund(e)), null));
	// Dauert es länger, steht dort eine Minute lang niemand. Ein alter Stand hielte jemanden für weg, der eben heimkam.
	const verlauf = await Promise.race([frage, new Promise<null>((f) => setTimeout(f, GEDULD_MS, null).unref())]);
	if (!verlauf || plan !== unterwegs_eingetragen().plan || haus().leitung !== 'ja') return [];
	return plan.personen.flatMap((p, nr) => {
		const z = von(p.entity);
		if (z?.state === 'home') return [];
		const a = aufenthalt(verlauf[p.entity] ?? [], jetzt.getTime() / 1000);
		if (!a) return [];
		const [name, bild] = [String(z?.attributes.friendly_name ?? p.entity.slice(7)), bildweg(z?.attributes.entity_picture)];
		return [{ nr, wo: a.wo && Object.hasOwn(plan.orte ?? {}, a.wo) ? plan.orte![a.wo] : a.wo, seit: a.seit, anfang: [...name.trim()][0]?.toUpperCase() ?? '', bild: bild && kennung(p.entity, bild), ...(p.ausschnitt ? { ausschnitt: p.ausschnitt } : {}), ...(p.hell ? { hell: p.hell } : {}) }];
	});
}

const bildschluessel = randomBytes(32);
/** Bindet den Link an Person und Bildweg, ohne beides zu verraten. */
const kennung = (entity: string, weg: string) => createHmac('sha256', bildschluessel).update(JSON.stringify([entity, weg])).digest('hex');

const HOECHSTENS = 5_000_000;
const KEIN_BILD = 'Kein Bild.';
type Personenbild = { daten: Uint8Array<ArrayBuffer>; typ: string };

/** Das Bild der `nr`-ten eingetragenen Person. Home Assistant und seine Wege sieht der Browser nicht. */
export async function unterwegs_bild(nr: string, version: string | null = null, erlaubt: string[] | null = null): Promise<Personenbild> {
	const { plan, von } = unterwegs_eingetragen();
	const p = /^\d$/.test(nr) ? plan?.personen[Number(nr)] : undefined;
	const weg = p && bildweg(von(p.entity)?.attributes.entity_picture);
	if (!p || !weg || (erlaubt && !erlaubt.includes(p.entity)) || (version !== null && version !== kennung(p.entity, weg))) throw new EingabeFehler(KEIN_BILD, 404);
	const bild = await bild_holen(weg);
	if (plan !== unterwegs_eingetragen().plan || weg !== bildweg(von(p.entity)?.attributes.entity_picture)) throw new EingabeFehler(KEIN_BILD, 404);
	return bild;
}

/** Das HA-Bild für die Vorschau. Die aufrufende Route prüft, wer es sehen darf. */
export async function person_bild(entity: string): Promise<Personenbild> {
	if (!entity.startsWith('person.')) throw new EingabeFehler(KEIN_BILD, 404);
	const weg = bildweg(unterwegs_eingetragen().von(entity)?.attributes.entity_picture);
	if (!weg) throw new EingabeFehler(KEIN_BILD, 404);
	return bild_holen(weg);
}

async function bild_holen(weg: string): Promise<Personenbild> {
	const r = await ha_holen(noetig().zugang, weg, AbortSignal.timeout(12_000)).catch(() => null);
	const typ = (r?.headers.get('content-type') ?? '').split(';', 1)[0].trim().toLowerCase();
	if (!r || r.status !== 200 || !/^image\/(jpeg|png|webp)$/.test(typ) || Number(r.headers.get('content-length') ?? 0) > HOECHSTENS) {
		await r?.body?.cancel();
		throw new EingabeFehler(KEIN_BILD, 404);
	}
	const daten = new Uint8Array(await r.arrayBuffer().catch(() => new ArrayBuffer(0)));
	if (!daten.length) throw new EingabeFehler(KEIN_BILD, 404);
	return { daten, typ };
}
