/**
 * Bilder der Kameras. Home Assistant gibt sie nur mit dem Token heraus, und der verlässt den
 * Server nie. Deshalb holt Hus sie und reicht sie weiter: nur von Kameras, die es zeigt, und nur,
 * solange sie an sind. Gespeichert wird nichts. Ein Standbild liegt eine Sekunde im Speicher,
 * damit mehrere offene Seiten dieselbe Kamera nicht mehrmals fragen.
 */
import type { Bildgroesse } from '#lib/kamera';
import { EingabeFehler } from './fehler';
import { HaFehler, ha_holen } from './ha/leitung';
import { haus, noetig } from './haus';

/** Darauf verkleinert Home Assistant. Volle Größe wären bei 4K bis zu zwei Megabyte je Bild. */
const GROESSEN: Record<Bildgroesse, [breite: number, hoehe: number]> = { klein: [320, 180], mittel: [960, 540], gross: [1920, 1080] };
export const ist_groesse = (w: string | null): w is Bildgroesse => !!w && Object.hasOwn(GROESSEN, w);

const FRISCH_MS = 900;
const HOECHSTENS = 12_000_000;
const KEIN_BILD = 'Die Kamera liefert gerade kein Bild.';

/** Wirft, wenn es von dieser Kamera nichts zu sehen gibt. */
function pruefen(id: string) {
	const g = haus().geraete[id];
	if (g?.art !== 'kamera') throw new EingabeFehler('Diese Kamera gibt es nicht.', 404);
	if (g.weg) throw new HaFehler(`${g.lang} meldet sich nicht.`);
	if (!g.an) throw new EingabeFehler(`${g.lang} ist aus.`, 409);
}

async function holen(weg: string, signal: AbortSignal): Promise<Response> {
	const zugang = noetig().zugang;
	try {
		return await ha_holen(zugang, weg, signal);
	} catch {
		throw new HaFehler(KEIN_BILD, 'zeit');
	}
}
const typ_von = (r: Response) => (r.headers.get('content-type') ?? '').split(';', 1)[0].trim().toLowerCase();

/* ---------- Standbilder ---------- */

export type Standbild = { daten: Uint8Array<ArrayBuffer>; typ: string };
const unterwegs = new Map<string, Promise<Standbild>>();
const eben = new Map<string, Standbild>();

async function abholen(id: string, groesse: Bildgroesse): Promise<Standbild> {
	const [breite, hoehe] = GROESSEN[groesse];
	const r = await holen(`/api/camera_proxy/${id}?width=${breite}&height=${hoehe}`, AbortSignal.timeout(12_000));
	const typ = typ_von(r);
	if (r.status !== 200 || !/^image\/(jpeg|png|webp)$/.test(typ) || Number(r.headers.get('content-length') ?? 0) > HOECHSTENS) {
		await r.body?.cancel();
		throw new HaFehler(KEIN_BILD);
	}
	const daten = new Uint8Array(await r.arrayBuffer().catch(() => new ArrayBuffer(0)));
	if (!daten.length) throw new HaFehler(KEIN_BILD);
	return { daten, typ };
}

export async function standbild(id: string, groesse: Bildgroesse): Promise<Standbild> {
	pruefen(id);
	const schluessel = `${groesse} ${id}`;
	const da = eben.get(schluessel);
	if (da) return da;
	let l = unterwegs.get(schluessel);
	if (!l) {
		l = abholen(id, groesse).finally(() => unterwegs.delete(schluessel));
		unterwegs.set(schluessel, l);
		l.then(
			(b) => {
				eben.set(schluessel, b);
				setTimeout(() => eben.get(schluessel) === b && eben.delete(schluessel), FRISCH_MS).unref();
			},
			() => undefined
		);
	}
	const b = await l;
	// Ging sie währenddessen aus, sieht das Bild auch niemand mehr.
	pruefen(id);
	return b;
}

/* ---------- Livebild ---------- */

/**
 * Home Assistant macht aus dem Livebild HLS: eine Liste und kurze Stücke unter einer Adresse, die
 * selbst der Schlüssel ist. Die Liste nennt die Stücke relativ, unter der von Hus geht das ebenso.
 */
const DATEI = /^(?:(?:master_)?playlist\.m3u8|init\.mp4|segment\/\d{1,9}(?:\.\d{1,5})?\.m4s)$/;
const FILM = ['application/vnd.apple.mpegurl', 'video/mp4', 'video/iso.segment'];
const filme = new Map<string, string>();

export async function film(id: string, datei: string, suche: URLSearchParams, signal: AbortSignal): Promise<Response> {
	pruefen(id);
	if (!DATEI.test(datei)) throw new EingabeFehler('Das gibt es nicht.', 404);
	if (datei === 'master_playlist.m3u8') {
		const { url } = await noetig().frage<{ url?: string }>({ type: 'camera/stream', entity_id: id, format: 'hls' });
		const m = /^(\/api\/hls\/[\w-]+\/)master_playlist\.m3u8$/.exec(url ?? '');
		if (!m) throw new HaFehler(KEIN_BILD);
		filme.set(id, m[1]);
	}
	const basis = filme.get(id);
	if (!basis) throw new EingabeFehler('Das Livebild ist zu Ende.', 404);
	// Damit fragt Safari nach dem nächsten Stück, und Home Assistant antwortet, sobald es da ist.
	const naechstes = ['_HLS_msn', '_HLS_part'].flatMap((k) => (/^\d{1,9}$/.test(suche.get(k) ?? '') ? [`${k}=${suche.get(k)}`] : []));
	const r = await holen(`${basis}${datei}${naechstes.length ? `?${naechstes.join('&')}` : ''}`, AbortSignal.any([signal, AbortSignal.timeout(30_000)]));
	if (r.status !== 200 || !FILM.includes(typ_von(r))) {
		await r.body?.cancel();
		if (r.status === 404) throw new EingabeFehler('Das Livebild ist zu Ende.', 404);
		throw new HaFehler(KEIN_BILD);
	}
	try {
		// Auf das nächste Stück wartet es bis zu zwei Sekunden. Ging sie dabei aus, sieht es niemand mehr.
		pruefen(id);
	} catch (x) {
		await r.body?.cancel();
		throw x;
	}
	return new Response(r.body, { headers: { 'content-type': typ_von(r), 'cache-control': 'no-store' } });
}
