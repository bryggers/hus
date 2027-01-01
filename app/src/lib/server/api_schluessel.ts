/**
 * Schlüssel für `/api/v1/` und `/metrics` (docs/api.md, Muster aus Pleje und
 * Styr). Im Klartext erscheint einer genau einmal, beim Anlegen; gespeichert
 * ist der SHA-256 (bei 192 Bit Zufall genügt das). Eine Seite öffnet ein
 * Schlüssel nie, und ein Schloss oder Tor auch nicht (hooks.server.ts,
 * schalten.ts).
 */
import { createHash, randomBytes } from 'node:crypto';
import { desc, eq } from 'drizzle-orm';
import { bereich_fuer, freigaben, NUR_LESEN, rechte, type Freigaben } from '#lib/ha_freigaben';
import { ist_uuid } from '#lib/uuid';
import { db } from './db';
import { apiSchluessel, benutzer } from './db/schema';
import { stroeme_schliessen } from './ereignisse';
import { EingabeFehler } from './fehler';

export type SchluesselBereich = 'haushalt' | 'lesen';
export const ist_schluessel_bereich = (w: unknown): w is SchluesselBereich => w === 'haushalt' || w === 'lesen';

const MUSTER = /^hus_[A-Za-z0-9_-]{32}$/;
/** Mehr braucht kein Haushalt; schützt vor einem Skript, das endlos welche anlegt. */
export const HOECHSTENS = 20;

const hash = (klartext: string) => createHash('sha256').update(klartext).digest('hex');

export async function schluessel_anlegen(o: { name: string; bereich: SchluesselBereich; von: string; freigaben?: Freigaben }, tx: Pick<typeof db, '$count' | 'insert'> = db) {
	const name = o.name.replace(/\s+/g, ' ').trim();
	if (!name || name.length > 60) throw new EingabeFehler('Bitte einen Namen mit höchstens 60 Zeichen angeben.');
	if ((await tx.$count(apiSchluessel)) >= HOECHSTENS) throw new EingabeFehler(`Mehr als ${HOECHSTENS} Schlüssel gehen nicht. Bitte erst einen widerrufen.`);
	const f = o.freigaben && freigaben(o.freigaben);
	const klartext = `hus_${randomBytes(24).toString('base64url')}`;
	const [z] = await tx
		.insert(apiSchluessel)
		.values({ name, hash: hash(klartext), anfang: klartext.slice(0, 8), bereich: f ? bereich_fuer(f) : o.bereich, freigaben: f, angelegtVon: o.von })
		.returning({ id: apiSchluessel.id });
	return { id: z.id, klartext };
}

export async function schluessel_liste() {
	const l = await db
		.select({
			id: apiSchluessel.id,
			name: apiSchluessel.name,
			anfang: apiSchluessel.anfang,
			bereich: apiSchluessel.bereich,
			freigaben: apiSchluessel.freigaben,
			von: benutzer.anzeigename,
			angelegtAm: apiSchluessel.angelegtAm,
			zuletztBenutztAm: apiSchluessel.zuletztBenutztAm
		})
		.from(apiSchluessel)
		.leftJoin(benutzer, eq(apiSchluessel.angelegtVon, benutzer.id))
		.orderBy(desc(apiSchluessel.angelegtAm));
	return l.map((s) => ({ ...s, freigaben: auswahl(s), angelegtAm: s.angelegtAm.toISOString(), zuletztBenutztAm: s.zuletztBenutztAm?.toISOString() ?? null }));
}

export async function schluessel_widerrufen(id: string): Promise<boolean> {
	if (!ist_uuid(id)) return false;
	const weg = await db.delete(apiSchluessel).where(eq(apiSchluessel.id, id)).returning({ id: apiSchluessel.id });
	// Erst jetzt: Vorher gälte er beim Wiederkommen noch.
	stroeme_schliessen(id);
	return weg.length > 0;
}

/** Mit der Person enden ihre Schlüssel, sie hat sie im Klartext gesehen. */
export async function schluessel_der_person_loeschen(benutzer_id: string): Promise<number> {
	const weg = await db.delete(apiSchluessel).where(eq(apiSchluessel.angelegtVon, benutzer_id)).returning({ id: apiSchluessel.id });
	for (const s of weg) stroeme_schliessen(s.id);
	return weg.length;
}

export type Treffer = { id: string; name: string; bereich: SchluesselBereich; freigaben: Freigaben | null };

/** Der Supervisor legt den App-Schlüssel auch bei einem Start mit älterem Schema an. */
function auswahl(s: { name: string; freigaben: Freigaben | null }) {
	return s.freigaben ? freigaben(s.freigaben) : s.name === 'Home Assistant (App)' ? NUR_LESEN : null;
}

export function darf(s: Treffer, weg: string, methode: string) {
	const liest = methode === 'GET' || methode === 'HEAD';
	const f = s.freigaben;
	if (!f) return liest || s.bereich === 'haushalt';
	if (liest) return weg === '/api/v1/info' || weg === '/api/v1/ereignisse' ||
		(weg === '/api/v1/verbund' && (f.lesen || f.verbinden)) ||
		(f.lesen && ['/api/v1/haus', '/api/v1/ablaeufe', '/api/v1/ablaeufe/[id]'].includes(weg));
	if (methode === 'DELETE') return f.verbinden && weg === '/api/v1/verbund/[app]';
	if (methode !== 'POST') return false;
	if (weg === '/api/v1/verbund') return f.verbinden;
	if (weg === '/api/v1/schalten') return f.rolllaeden;
	return f.ablaeufe && ['/api/v1/ablaeufe/[id]/starten', '/api/v1/ablaeufe/[id]/nachholen'].includes(weg);
}

/** Eine alte Seite darf inzwischen entzogene Rechte nicht ohne erneute Bestätigung zurückgeben. */
export async function freigaben_speichern(id: string, f: Freigaben, vorher: Freigaben, von: string) {
	await db.transaction(async (tx) => {
		const [b] = await tx.select().from(benutzer).where(eq(benutzer.id, von)).for('update');
		if (!b || b.entferntAm || b.rolle !== 'alles') throw new EingabeFehler('Nur Erwachsene dürfen Freigaben ändern.', 403);
		const [s] = await tx.select().from(apiSchluessel).where(eq(apiSchluessel.id, id)).for('update');
		const alt = s && auswahl(s);
		if (!alt || rechte.some((key) => alt[key] !== vorher[key])) throw new EingabeFehler('Der Zugang hat sich geändert. Bitte öffne ihn erneut.', 409);
		await tx.update(apiSchluessel).set({ freigaben: f, bereich: bereich_fuer(f) }).where(eq(apiSchluessel.id, id));
	});
	stroeme_schliessen(id);
}

/** Gilt der Schlüssel? Vermerkt höchstens einmal je Minute, wann er zuletzt benutzt wurde. */
export async function schluessel_aufloesen(klartext: string): Promise<Treffer | null> {
	if (!MUSTER.test(klartext)) return null;
	const [z] = await db
		.select({ s: apiSchluessel, entfernt: benutzer.entferntAm, rolle: benutzer.rolle })
		.from(apiSchluessel)
		.leftJoin(benutzer, eq(apiSchluessel.angelegtVon, benutzer.id))
		.where(eq(apiSchluessel.hash, hash(klartext)));
	// Entstand er genau, während die Person entfernt oder herabgestuft wurde, ist er noch da und gilt trotzdem nicht. Einer ohne Person (vom Server angelegt) gilt.
	if (!z || z.entfernt || (z.rolle && z.rolle !== 'alles')) return null;
	const { s } = z;
	// Lässt sich das nicht vermerken, etwa auf voller Platte, gilt er trotzdem.
	if (Date.now() - (s.zuletztBenutztAm?.getTime() ?? 0) > 60_000) await db.update(apiSchluessel).set({ zuletztBenutztAm: new Date() }).where(eq(apiSchluessel.id, s.id)).catch(() => undefined);
	return { id: s.id, name: s.name, freigaben: auswahl(s), bereich: ist_schluessel_bereich(s.bereich) ? s.bereich : 'lesen' };
}

/** Gibt es ihn noch, und gehört die Person dazu, die ihn angelegt hat? Für offene Ereignisströme und alles, was dauert. */
export async function schluessel_gilt(id: string, pruefen?: (s: Treffer) => boolean): Promise<boolean> {
	const [z] = await db.select({ s: apiSchluessel, entfernt: benutzer.entferntAm, rolle: benutzer.rolle }).from(apiSchluessel).leftJoin(benutzer, eq(apiSchluessel.angelegtVon, benutzer.id)).where(eq(apiSchluessel.id, id));
	return !!z && !z.entfernt && (!z.rolle || z.rolle === 'alles') && (!pruefen || pruefen({
		id, name: z.s.name, freigaben: auswahl(z.s), bereich: ist_schluessel_bereich(z.s.bereich) ? z.s.bereich : 'lesen'
	}));
}
