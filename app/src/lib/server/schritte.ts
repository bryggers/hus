/**
 * Was in einem neuen Haushalt noch zu tun ist (lib/schritte.ts). Gelesen wird es bei jedem Laden der App, deshalb
 * ist ein eingerichteter Haushalt mit einer einzigen Abfrage fertig. Bestehende bekommen es beim Aktualisieren gleich ausgeschaltet.
 */
import { and, count, isNull, ne } from 'drizzle-orm';
import { als_tuer } from '#lib/einstellungen';
import { OHNE_HOEHE } from '#lib/etagen';
import { passkey_geht } from '#lib/geraet';
import { blaetter } from '#lib/grundriss';
import { etwas_zu_oeffnen } from '#lib/haus';
import { SORTEN } from '#lib/maschinenquelle';
import { aenderbar } from '#lib/planer';
import { ZU_BESTAETIGEN, type Fehlende, type Schritt } from '#lib/schritte';
import { nacheinander } from './anpassen';
import { db } from './db';
import { benutzer, type Benutzer } from './db/schema';
import { einladungen_offen } from './einladung';
import { einstellung_lesen, einstellung_setzen } from './einstellung';
import { EingabeFehler } from './fehler';
import { alle_bereiche, alle_etagen, haus, kandidaten, maschinenquellen, meldende_maschinen, seiten_neu } from './haus';
import { einlass_hinweis } from './ingress';
import { fragliche_antriebe, tuer_vorschlag, vermutete_innentueren, vermutete_oeffnungen } from './nachfragen';
import { passkeys_von } from './passkey';
import { push_bereit } from './push';

type Fertig = (typeof ZU_BESTAETIGEN)[number];
function gemerkt(roh: string | null): Fertig[] {
	try {
		const l: unknown = JSON.parse(roh ?? '[]');
		return Array.isArray(l) ? ZU_BESTAETIGEN.filter((x) => l.includes(x)) : [];
	} catch {
		return [];
	}
}

/**
 * `null`: Niemand will sie mehr sehen. Leer: Gerade ist nichts zu tun. `herkunft`: Unter welcher Adresse die Seite offen ist. `in_ha`: in
 * der Seitenleiste von Home Assistant, dort kommen keine Mitteilungen an.
 */
export async function schritte_offen(ich: Benutzer, { herkunft, in_ha = false }: { herkunft?: string; in_ha?: boolean }): Promise<Schritt[] | null> {
	const roh = await einstellung_lesen('erste_schritte');
	if (roh === 'aus') return null;
	const h = haus();
	if (h.leitung === 'aus') return [{ art: 'verbinden' }];
	// Solange Home Assistant sich nicht meldet, fehlt alles, und nichts davon ist zu tun.
	if (h.leitung !== 'ja' || !alle_etagen().length) return [];
	const fertig = gemerkt(roh);
	const [[{ n: personen }], links, schluessel] = await Promise.all([
		db.select({ n: count() }).from(benutzer).where(and(isNull(benutzer.entferntAm), ne(benutzer.rolle, 'anzeige'))),
		einladungen_offen(),
		herkunft ? passkeys_von(ich.id, herkunft) : []
	]);
	const l: Schritt[] = [];
	const zahlen: Partial<Record<Fehlende, number>> = {};
	const alles = kandidaten();
	for (const k of alles) if (k.ohne_raum) ((art: Fehlende) => (zahlen[art] = (zahlen[art] ?? 0) + 1))(k.kuehlt ? 'klimaanlage' : k.behang ?? k.art);
	if (!alle_bereiche().length) l.push({ art: 'raeume' });
	else if (Object.keys(zahlen).length) l.push({ art: 'ohne_raum', zahlen });
	const ohne = h.etagen.find((e) => e.rang === OHNE_HOEHE);
	// Kennt Home Assistant gar keine Etagen, ist es eine Wohnung, und niemandem fehlt etwas.
	if (ohne && alle_etagen().some((e) => e.art === 'haus' && e.id !== ohne.id)) l.push({ art: 'ohne_etage', etage: ohne.id, raeume: h.raeume.filter((r) => r.etage === ohne.id).map((r) => r.name).sort((a, b) => a.localeCompare(b, 'de', { numeric: true })) });
	const fraglich = fertig.includes('tueren') ? [] : [...vermutete_oeffnungen(alles), ...fragliche_antriebe(alles), ...alles.filter((k) => k.art === 'schloss' && k.sichtbar && tuer_vorschlag(alles, k.id)), ...vermutete_innentueren(alles)];
	const kontakt = alles.some(als_tuer);
	const rolllaeden = !fertig.includes('tueren') && kontakt ? alles.filter((k) => k.sichtbar && k.art === 'rollladen' && k.tuer === undefined && !h.geraete[k.id]?.nur_lamellen).length : 0;
	// Zwei davon heißen in Hus ohne ihren Raum einfach „Tür“. Schloss und Kontakt heißen oft gleich, einmal genügt.
	if (fraglich.length || rolllaeden) l.push({ art: 'tueren', namen: [...new Set(fraglich.map((k) => k.ha_name))], ...(rolllaeden ? { rolllaeden } : {}) });
	if (!fertig.includes('grundriss')) {
		const etagen = blaetter(h).filter((b) => b.id !== 'draussen');
		const offen = etagen.find((b) => b.schluessel === null && b.zimmer.length > 1 && aenderbar(h.grundriss, b));
		if (offen) l.push({ art: 'grundriss', etage: offen.id, name: etagen.length > 1 ? offen.name : undefined });
	}
	if (!h.nur_zeigen.includes('oeffnen') && etwas_zu_oeffnen(h)) {
		if (passkey_geht(herkunft)) schluessel.some((p) => p.hier) || l.push({ art: 'face_id' });
		// Wer schon einen hat, kennt die richtige Adresse und ist nur gerade unter einer anderen hier.
		else if (!schluessel.length) l.push({ art: 'https' });
	}
	if (personen < 2 && !links.some((e) => e.rolle !== 'anzeige')) l.push({ art: 'einladen', einlass: einlass_hinweis('dort') });
	const da = new Set(maschinenquellen().flatMap((q) => q.passt ?? []));
	if (da.size && !meldende_maschinen().length) l.push({ art: 'maschinen', sorten: SORTEN.map((s) => s.sorte).filter((s) => da.has(s)), ...(push_bereit() && !in_ha && herkunft?.startsWith('https:') ? {} : { stumm: true as const }) });
	return l;
}

/** Offene Seiten, auch auf anderen Geräten, fragen danach neu (routes/+layout.svelte). */
async function merken(wert: string) {
	await einstellung_setzen('erste_schritte', wert);
	seiten_neu();
}
/** Für alle im Haushalt: Wer es nicht mehr sehen will, meint die Karte und nicht nur sein Telefon. */
export const schritte_ausblenden = () => nacheinander(() => merken('aus'));
export const schritt_erledigt = (art: string) =>
	nacheinander(async () => {
		if (!(ZU_BESTAETIGEN as readonly string[]).includes(art)) throw new EingabeFehler('Das versteht Hus nicht.');
		const roh = await einstellung_lesen('erste_schritte');
		if (roh !== 'aus') await merken(JSON.stringify([...new Set([...gemerkt(roh), art])]));
	});
