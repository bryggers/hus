/** Eine Maschine gehört dem Haus. Bei einem Wechsel des Sensors ziehen auch die persönlichen Mitteilungen mit. */
import { createHash, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { frei, MASCHINEN, mit_durchgang, mit_schalter, quelle_fuer, sensorfelder, type Auswahl, type Eintrag, type Sensoren, type Signal } from '#lib/maschinen';
import { nacheinander } from './anpassen';
import { db } from './db';
import { ablauf, fertigMeldung, geraet, type GeraetAbweichung } from './db/schema';
import { EingabeFehler } from './fehler';
import { alle_bereiche, haus, kandidaten, maschinenquellen_frisch, neu_bauen } from './haus';

const veraltet = () => new EingabeFehler('Die Maschine hat sich inzwischen geändert. Schließe das Blatt und öffne es erneut.', 409);
const stand = (g?: GeraetAbweichung) => createHash('sha256').update(JSON.stringify(g ?? null)).digest('hex');
const schalter_id = (id: string) => /^(switch|input_boolean)\./.test(id);
const ist_schalter = (g: GeraetAbweichung) => schalter_id(g.id) && (!g.art || g.art === 'schalter');

function eintrag(g: GeraetAbweichung): Eintrag | null {
	const symbol = g.symbol ?? (g.art === 'maschine' ? 'waschmaschine' : null);
	const s = MASCHINEN.find((x) => x.sorte === symbol);
	if (!s || (g.art !== 'maschine' && !(ist_schalter(g) && mit_schalter(s.sorte)))) return null;
	const k = kandidaten().find((x) => x.id === g.id);
	const sensoren: Sensoren = {};
	for (const f of sensorfelder[s.sorte]) if (g.angaben?.[f]) sensoren[f] = g.angaben[f];
	return { id: g.id, sorte: s.sorte, schalter: ist_schalter(g), name: g.name ?? k?.name ?? s.name, raum: g.raum, sichtbar: g.sichtbar !== false,
		sensoren, dauerlauf: g.angaben?.dauerlauf, vorher: stand(g) };
}

export async function maschinen_lesen() {
	const geraete = await db.select().from(geraet);
	const maschinen = geraete.flatMap((g) => eintrag(g) ?? []).sort((a, b) => a.name.localeCompare(b.name, 'de', { numeric: true }));
	return { maschinen, wahl: await maschinenquellen_frisch(geraete) };
}

const fehlt = () => new EingabeFehler('Das gibt es in Home Assistant nicht mehr, oder es gehört schon zu einer Maschine. Wähle einen anderen Sensor.');
function pruefen(liste: Signal[], id: string, alt?: Eintrag) {
	if (!id || !liste.some((q) => q.id === id && frei(q, alt?.id))) throw fehlt();
}

function lesen(form: FormData, w: Auswahl, geraete: GeraetAbweichung[], alt?: Eintrag): GeraetAbweichung {
	const feld = (k: string) => String(form.get(k) ?? '').trim();
	const s = MASCHINEN.find((x) => x.sorte === feld('sorte'));
	if (!s) throw new EingabeFehler('Diese Maschine kennt Hus nicht.');
	const sorte = s.sorte;
	if (alt && alt.sorte !== sorte) throw veraltet();
	const id = feld('id');
	const schalter = alt?.schalter ?? (sorte === 'pumpe' || (sorte === 'kaffee' && schalter_id(id)));
	const strom = mit_durchgang(sorte) && id === feld('leistung');
	if (schalter && alt && id !== alt.id) throw veraltet();
	if (!alt || id !== alt.id || strom !== (alt.sensoren.leistung === id)) {
		pruefen(schalter ? w.schalter : strom ? w.leistung : sorte === 'usv' ? w.binaer : w.status, id, alt);
	}
	const ziel = geraete.find((g) => g.id === id);
	if (ziel && id !== alt?.id && (!schalter || !ist_schalter(ziel) || eintrag(ziel))) throw veraltet();
	const basis = alt ? geraete.find((g) => g.id === alt.id)! : ziel;
	const name = feld('name') || s.name;
	const raum = feld('raum') || null;
	if (name.length > 60 || name.includes('\0')) throw new EingabeFehler('Gib der Maschine einen Namen mit höchstens 60 Zeichen.');
	if (raum && raum !== alt?.raum && !alle_bereiche().some((b) => b.id === raum)) throw new EingabeFehler('Diesen Bereich gibt es in Home Assistant nicht mehr.');
	const angaben = { ...basis?.angaben };
	if (name !== (alt?.name ?? basis?.name)) delete angaben.lang;
	const genutzt = new Set([id]);
	const felder = sorte === 'kaffee' && !schalter ? [] : sensorfelder[sorte];
	for (const f of felder) {
		const wert = feld(f);
		if (!wert) {
			delete angaben[f];
			continue;
		}
		if (wert !== alt?.sensoren[f]) pruefen(w[quelle_fuer[f]], wert, alt);
		if (genutzt.has(wert) && !(f === 'leistung' && strom)) throw new EingabeFehler('Wähle für jede Angabe einen eigenen Sensor.');
		genutzt.add(wert);
		angaben[f] = wert;
	}
	if (sorte === 'pumpe') {
		const stunden = Number(feld('dauerlauf'));
		if (feld('dauerlauf') && (!Number.isInteger(stunden) || stunden < 1 || stunden > 48)) throw new EingabeFehler('Wähle für die Warnung 1 bis 48 volle Stunden.');
		if ((stunden || angaben.leistung) && !angaben.laeuft) throw new EingabeFehler('Wähle zuerst, woran Hus sieht, dass die Pumpe läuft.');
		if (stunden) angaben.dauerlauf = stunden;
		else delete angaben.dauerlauf;
	}
	if (schalter && (angaben.fertig_um || angaben.wartet) && !angaben.programm) throw new EingabeFehler('Wähle zuerst den Sensor für das Programm.');
	return { id, sichtbar: alt ? basis!.sichtbar : true, art: schalter ? basis?.art ?? null : 'maschine', symbol: sorte === 'dampfgarer' ? 'backofen' : sorte,
		name: alt && name === alt.name && alt.id === id ? basis!.name : name, raum, rang: basis?.rang ?? null, angaben: Object.keys(angaben).length ? angaben : null };
}

/** Beim Schalter nur die Zuordnung lösen. Er behält seinen Platz und seinen Schutz. */
function ohne_maschine(g: GeraetAbweichung, m: Eintrag) {
	if (!m.schalter) return;
	const a = { ...g.angaben };
	for (const f of sensorfelder[m.sorte]) delete a[f];
	if (m.sorte === 'pumpe') delete a.dauerlauf;
	return { ...g, symbol: null, angaben: Object.keys(a).length ? a : null };
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
async function umziehen(tx: Tx, alt: string, neu?: string) {
	for (const a of await tx.select().from(ablauf)) {
		if (!a.pruefungen.some((p) => p.ids?.includes(alt))) continue;
		if (!neu) throw new EingabeFehler(`Der Ablauf „${a.name}“ prüft diese Maschine. Entferne sie zuerst aus dem Ablauf.`);
		const pruefungen = a.pruefungen.map((p) => p.ids?.includes(alt) ? { ...p, ids: [...new Set(p.ids.map((id) => id === alt ? neu : id))] } : p);
		await tx.update(ablauf).set({ pruefungen }).where(eq(ablauf.id, a.id));
	}
	if (neu) {
		await tx.delete(fertigMeldung).where(eq(fertigMeldung.geraetId, neu));
		await tx.update(fertigMeldung).set({ geraetId: neu }).where(eq(fertigMeldung.geraetId, alt));
	}
	await tx.delete(geraet).where(eq(geraet.id, alt));
}

const entfernt = new Map<string, { nr: string; bis: number; alt: GeraetAbweichung; danach: string; meldungen: (typeof fertigMeldung.$inferSelect)[] }>();

export const maschinen_sichern = (form: FormData, wer: string, bestaetigen: () => Promise<void>) => nacheinander(async () => {
	let nr: string | undefined;
	await neu_bauen(async () => {
		const geraete = await db.select().from(geraet);
		if (form.has('zurueck')) {
			const z = entfernt.get(wer);
			if (!z || z.nr !== form.get('zurueck') || z.bis < Date.now()) throw new EingabeFehler('Diese Maschine lässt sich nicht mehr zurückholen.');
			if (stand(geraete.find((g) => g.id === z.alt.id)) !== z.danach) throw veraltet();
			const m = eintrag(z.alt)!;
			if (m.schalter) await bestaetigen();
			const ids = new Set([m.id, ...Object.entries(m.sensoren).flatMap(([k, v]) => k === 'nur_wenn' ? [] : [v])]);
			if (geraete.some((g) => g.id !== m.id && [g.id, ...Object.values(eintrag(g)?.sensoren ?? {})].some((id) => ids.has(id)))) throw veraltet();
			await db.transaction(async (tx) => {
				await tx.insert(geraet).values(z.alt).onConflictDoUpdate({ target: geraet.id, set: z.alt });
				if (z.meldungen.length) await tx.insert(fertigMeldung).values(z.meldungen).onConflictDoNothing();
			});
			entfernt.delete(wer);
			return;
		}
		const alt = geraete.find((g) => g.id === form.get('ursprung'));
		const m = alt && eintrag(alt);
		if ((form.get('ursprung') || form.get('vorher')) && (!m || m.vorher !== form.get('vorher'))) throw veraltet();
		if (form.get('entfernen') === 'ja') {
			if (!alt || !m) throw veraltet();
			if (m.schalter) await bestaetigen();
			const bleibt = ohne_maschine(alt, m);
			const meldungen = await db.transaction(async (tx) => {
				if (bleibt) await tx.update(geraet).set(bleibt).where(eq(geraet.id, alt.id));
				else await umziehen(tx, alt.id);
				return tx.delete(fertigMeldung).where(eq(fertigMeldung.geraetId, alt.id)).returning();
			});
			nr = randomUUID();
			const jetzt = Date.now();
			for (const [id, z] of entfernt) if (z.bis < jetzt) entfernt.delete(id);
			entfernt.set(wer, { nr, bis: jetzt + 600_000, alt, danach: stand(bleibt), meldungen });
			return;
		}
		if (haus().leitung !== 'ja') throw new EingabeFehler('Hus hat keine Verbindung zu Home Assistant. Versuche es nach dem Verbinden erneut.');
		const neu = lesen(form, await maschinenquellen_frisch(geraete), geraete, m ?? undefined);
		if (ist_schalter(neu)) await bestaetigen();
		await db.transaction(async (tx) => {
			if (alt && alt.id !== neu.id) await umziehen(tx, alt.id, neu.id);
			await tx.insert(geraet).values(neu).onConflictDoUpdate({ target: geraet.id, set: neu });
		});
	});
	return { ok: true, nr };
});
