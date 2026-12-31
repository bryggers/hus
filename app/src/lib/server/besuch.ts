/** Klingel, Personensensoren und Paketablagen für das ganze Haus. Wer davon etwas hört, entscheidet jede Person im Konto. */
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { nacheinander } from './anpassen';
import { db } from './db';
import { geraet, type GeraetAngaben } from './db/schema';
import { ANGABEN } from './einrichtung_pruefen';
import { einstellung_lesen, einstellung_setzen } from './einstellung';
import { EingabeFehler } from './fehler';
import { ENTITY } from './ha/modell';
import { besuchsquellen, haus, kandidaten, klingel_deuten, name_von, neu_bauen } from './haus';
import { klingel_lesbar, type Klingel } from './klingel';

type Kamera = { id: string; person: string; ort?: string };
type Ablage = { id: string; paket: string; paket_tuer?: string };

async function zuordnungen() {
	const klingel = klingel_deuten(await einstellung_lesen('klingel'));
	const kameras: Kamera[] = [];
	const ablagen: Ablage[] = [];
	for (const { id, a } of await db.select({ id: geraet.id, a: geraet.angaben }).from(geraet)) {
		if (a?.person && id.startsWith('camera.')) kameras.push({ id, person: a.person, ort: a.ort });
		if (a?.paket) ablagen.push({ id, paket: a.paket, paket_tuer: a.paket_tuer });
	}
	return { klingel, kameras, ablagen };
}

/** Auch ein ausgeblendeter Kontakt kann der Klingel sagen, dass jemand geöffnet hat. Pakete meldet nur eine sichtbare Außentür. */
function auswahl(klingel: Klingel | null) {
	const { geraete } = haus();
	const ziele = kandidaten().filter((k) => ENTITY.test(k.id));
	const mit_name = ({ id }: { id: string }) => ({ id, name: name_von(id) });
	const nach_name = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, 'de', { numeric: true });
	const tueren = ziele.filter((k) => k.art === 'oeffnung' && (k.id === klingel?.tuer || k.sichtbar || (!k.griff && k.ohne_klasse !== true && k.verborgen !== 'fremd'))).map(mit_name).sort(nach_name);
	const draussen = tueren.filter(({ id }) => geraete[id]?.art === 'oeffnung' && !geraete[id].innen);
	const kameras = ziele.filter((k) => geraete[k.id]?.art === 'kamera').map(mit_name).sort(nach_name);
	return {
		quellen: besuchsquellen().sort(nach_name),
		tueren, kameras,
		ablagen: draussen.filter(({ id }) => id !== klingel?.entity),
		kennt_personen: Object.values(geraete).some((g) => g.art === 'person')
	};
}

export async function besuch_lesen() {
	const bisher = await zuordnungen();
	return { bisher, wahl: auswahl(bisher.klingel) };
}

const fehlt = (was: string) => new EingabeFehler(`Hus findet ${was} nicht mehr. Öffne die Seite erneut und wähle noch einmal.`);
const veraltet = () => new EingabeFehler('Die Zuordnung hat sich inzwischen geändert. Schließe das Blatt und öffne es erneut.', 409);

/** Ein Blatt ändert nur seine beiden Angaben. Name, Kameraschalter und die anderen Einstellungen bleiben auch bei Änderungen von einem zweiten Gerät erhalten. */
async function eintragen(id: string, aenderung: Partial<GeraetAngaben>) {
	const [alt] = await db.select().from(geraet).where(eq(geraet.id, id));
	const angaben = { ...alt?.angaben, ...aenderung };
	for (const k of Object.keys(angaben) as (keyof GeraetAngaben)[]) if (angaben[k] === undefined) delete angaben[k];
	const wert = Object.keys(angaben).length ? angaben : null;
	if (!wert && alt && !Object.entries(alt).some(([k, w]) => k !== 'angaben' && k !== 'id' && w !== null)) {
		await db.delete(geraet).where(eq(geraet.id, id));
	} else await db.insert(geraet).values({ id, angaben: wert }).onConflictDoUpdate({ target: geraet.id, set: { angaben: wert } });
}

type Zuordnung = Klingel | Kamera | Ablage;
/** Die Datei darf denselben Sensor mehrfach verwenden. Rückgängig darf keine neue Doppelbelegung schaffen. */
function mitbenutzt(w: Zuordnung, stand: Awaited<ReturnType<typeof zuordnungen>>): string[] {
	if ('person' in w) return stand.kameras.filter((k) => k.id !== w.id && k.person === w.person).map((k) => k.id);
	if ('entity' in w) return stand.ablagen.filter((a) => a.id === w.entity).map((a) => a.id);
	return stand.klingel?.entity === w.id ? [w.id] : [];
}

type Entfernt = { wert: Zuordnung; gemeinsam: string[] };
/** Nur die entfernte Zuordnung zurückholen, auch wenn Home Assistant oder das Gerät inzwischen fehlen. */
const entfernt = new Map<string, Entfernt & { nr: string; bis: number }>();

async function zurueckholen(wer: string, nr: string) {
	const z = entfernt.get(wer);
	if (!z || z.nr !== nr || z.bis < Date.now()) throw new EingabeFehler('Diese Zuordnung lässt sich nicht mehr zurückholen.');
	const jetzt = await zuordnungen();
	const w = z.wert;
	const belegt = 'entity' in w ? !!jetzt.klingel : ('person' in w ? jetzt.kameras : jetzt.ablagen).some((x) => x.id === w.id);
	if (belegt || mitbenutzt(w, jetzt).some((id) => !z.gemeinsam.includes(id))) {
		throw new EingabeFehler('Dieses Gerät ist inzwischen anders zugeordnet. Die neue Zuordnung bleibt bestehen.');
	}
	if ('entity' in w) await einstellung_setzen('klingel', JSON.stringify(w));
	else if ('person' in w) await eintragen(w.id, { person: w.person, ort: w.ort });
	else await eintragen(w.id, { paket: w.paket, paket_tuer: w.paket_tuer });
	entfernt.delete(wer);
}

export const besuch_sichern = (form: FormData, wer: string) => nacheinander(async () => {
	let nr: string | undefined;
	await neu_bauen(async () => {
		const zurueck = form.get('zurueck');
		if (typeof zurueck === 'string') return zurueckholen(wer, zurueck);
		const alt = await aendern(form);
		if (alt) {
			nr = randomUUID();
			const jetzt = Date.now();
			for (const [id, z] of entfernt) if (z.bis < jetzt) entfernt.delete(id);
			entfernt.set(wer, { nr, bis: jetzt + 10 * 60_000, ...alt });
		}
	});
	return { ok: true, nr };
});

async function aendern(form: FormData): Promise<Entfernt | void> {
	const feld = (name: string) => String(form.get(name) ?? '').trim();
	const art = feld('art');
	const id = feld('id');
	const { bisher, wahl } = await besuch_lesen();
	const kamera = bisher.kameras.find((x) => x.id === id);
	const ablage = bisher.ablagen.find((x) => x.id === id);
	const alt = art === 'klingel' ? bisher.klingel : art === 'kamera' ? kamera : art === 'paket' ? ablage : null;
	if (feld('vorher') !== JSON.stringify(alt ?? null)) throw veraltet();
	if (feld('entfernen') === 'ja') {
		if (!alt) throw veraltet();
		if ('entity' in alt) await einstellung_setzen('klingel', null);
		else if ('person' in alt) await eintragen(id, { person: undefined, ort: undefined });
		else await eintragen(id, { paket: undefined, paket_tuer: undefined });
		return { wert: alt, gemeinsam: mitbenutzt(alt, bisher) };
	}
	if (haus().leitung !== 'ja') throw new EingabeFehler('Hus hat keine Verbindung zu Home Assistant. Versuche es nach dem Verbinden erneut.');
	const entity = feld('entity');
	const quelle = wahl.quellen.find((q) => q.id === entity);
	if (art === 'klingel') {
		const gleiche = bisher.klingel?.entity === entity;
		if (!quelle && !gleiche) throw fehlt('diese Klingel');
		if (!gleiche && bisher.ablagen.some((x) => x.id === entity)) throw new EingabeFehler('Dieser Kontakt meldet schon Pakete. Wähle den Taster der Klingel.');
		const tuer = feld('tuer') || undefined;
		if (tuer === entity) throw new EingabeFehler('Die Klingel und der Türkontakt müssen zwei verschiedene Geräte sein.');
		if (tuer && !wahl.tueren.some((t) => t.id === tuer) && tuer !== bisher.klingel?.tuer) throw fehlt('diese Tür');
		const bei = feld('bei') || undefined;
		const k = klingel_lesbar({ entity, bei, tuer });
		if (!k || (bei && quelle?.arten?.length && !quelle.arten.includes(bei) && !(gleiche && bisher.klingel?.bei === bei))) {
			throw new EingabeFehler('Wähle, was die Klingel beim Drücken meldet.');
		}
		return einstellung_setzen('klingel', JSON.stringify(k));
	}
	if (!ENTITY.test(id)) throw fehlt('dieses Gerät');
	const ort = feld('ort');
	if (ort && !ANGABEN.ort(ort)) throw new EingabeFehler('Der Ort darf höchstens 40 Zeichen haben.');
	if (art === 'kamera' && id.startsWith('camera.')) {
		if (!wahl.kameras.some((k) => k.id === id)) throw fehlt('diese Kamera');
		if (!ANGABEN.person(entity) || (!quelle && kamera?.person !== entity)) throw fehlt('diesen Personensensor');
		if (kamera?.person !== entity && bisher.kameras.some((k) => k.person === entity)) throw new EingabeFehler('Dieser Sensor gehört schon zu einer anderen Kamera. Wähle den Sensor dieser Kamera.');
		return eintragen(id, { person: entity, ort: ort || undefined });
	}
	if (art === 'paket' && /^(binary_sensor|sensor|group)\./.test(id)) {
		const wort = feld('wort');
		if (!bisher.klingel) throw new EingabeFehler('Richte zuerst die Klingel ein. So erkennt Hus, dass jemand ein Paket bringt.');
		if (!wahl.ablagen.some((t) => t.id === id)) throw fehlt('diesen Außenkontakt');
		if (!ort) throw new EingabeFehler('Gib an, wo die Pakete liegen, etwa „im Schuppen“.');
		if (wort && !ANGABEN.paket_tuer(wort)) throw new EingabeFehler('Der Name der Tür darf höchstens 40 Zeichen haben.');
		return eintragen(id, { paket: ort, paket_tuer: wort || undefined });
	}
	throw new EingabeFehler('Diese Zuordnung kennt Hus nicht.');
}
