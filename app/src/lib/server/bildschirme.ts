/** Die gemeinsamen Quellen für die Bildschirme an der Wand. Ein Blatt ändert eine Zuordnung, nie die ganze Einrichtung. */
import { randomUUID } from 'node:crypto';
import { autolaenge, ORTE_HOECHSTENS, ORTSLAENGE, PERSONEN_HOECHSTENS } from '#lib/wandwahl';
import { nacheinander } from './anpassen';
import { auto_lesbar, type Autoquelle } from './auto';
import { einstellung_lesen, einstellung_setzen } from './einstellung';
import { EingabeFehler } from './fehler';
import { haus, neu_bauen, wand_deuten, wandquellen } from './haus';
import { muell_lesbar } from './muell';
import { unterwegs_lesbar, type Unterwegsplan } from './unterwegsplan';

type Wahl = ReturnType<typeof wandquellen>;
type Bereich = keyof typeof wand_deuten;
type Feld = (name: string) => string;

export async function bildschirme_lesen() {
	const [auto, muell, unterwegs] = await Promise.all([einstellung_lesen('auto'), einstellung_lesen('muell'), einstellung_lesen('unterwegs')]);
	return { bisher: { auto: wand_deuten.auto(auto), muell: wand_deuten.muell(muell), unterwegs: wand_deuten.unterwegs(unterwegs) }, wahl: wandquellen() };
}

const veraltet = () => new EingabeFehler('Die Auswahl hat sich inzwischen geändert. Schließe das Blatt und öffne es erneut.', 409);

/** Fehlende Geräte aus der Datei dürfen bleiben. Neu zuordnen lässt sich nur eine passende Quelle aus Home Assistant. */
function quelle(liste: { id: string }[], id: string, alt: string | undefined, was: string) {
	if (id && id !== alt && !liste.some((q) => q.id === id)) throw new EingabeFehler(`Hus findet ${was} nicht. Öffne die Seite erneut und wähle noch einmal.`);
	return id || undefined;
}

function auto(feld: Feld, w: Wahl, alt: Autoquelle | null) {
	const symbol = feld('symbol') || undefined;
	const preis = quelle(w.preis, feld('preis'), alt?.preis, 'den Kraftstoffpreis');
	const name = feld('name');
	if (!name) throw new EingabeFehler('Gib dem Auto einen Namen.');
	const laenge = autolaenge(!!symbol, !!preis);
	if (name.length > laenge) throw new EingabeFehler(`Für den Namen ist Platz für ${laenge} Zeichen. Kürze ihn bitte.`);
	const a = auto_lesbar({
		name, symbol, preis,
		entity: quelle(w.tank, feld('entity'), alt?.entity, 'den Sensor für Tank oder Akku'),
		reichweite: quelle(w.reichweite, feld('reichweite'), alt?.reichweite, 'die Reichweite in Kilometern'),
		stand: quelle(w.stand, feld('stand'), alt?.stand, 'den Zeitpunkt der letzten Meldung')
	});
	if (!a) throw new EingabeFehler('Wähle einen Sensor für Tank oder Akku und ein passendes Symbol.');
	return a;
}

function person(feld: Feld, w: Wahl, alt: Unterwegsplan | null, weg: boolean) {
	const id = feld('id');
	const personen = [...(alt?.personen ?? [])];
	const bisher = personen.findIndex((p) => p.entity === id);
	if (id && bisher < 0) throw veraltet();
	if (bisher >= 0) personen.splice(bisher, 1);
	if (weg) {
		if (!id) throw veraltet();
		return personen.length ? { ...alt, personen } : null;
	}
	const entity = quelle(w.personen, feld('entity'), id, 'diese Person');
	if (!entity || (id && entity !== id)) throw new EingabeFehler('Wähle eine Person aus Home Assistant.');
	if (personen.some((p) => p.entity === entity)) throw new EingabeFehler('Diese Person steht schon an der Wand.');
	if (personen.length >= PERSONEN_HOECHSTENS) throw new EingabeFehler('An der Wand ist Platz für vier Personen.');
	const platz = feld('platz') ? Number(feld('platz')) : personen.length + 1;
	if (!Number.isInteger(platz) || platz < 1 || platz > personen.length + 1) throw new EingabeFehler('Wähle einen Platz für die Person.');
	const hell = feld('hell') ? Number(feld('hell')) : 1;
	const breit = feld('breit') ? Number(feld('breit')) : 100;
	const x = Number(feld('x')), y = Number(feld('y'));
	personen.splice(platz - 1, 0, { entity, ...(breit !== 100 || x !== 0 || y !== 0 ? { ausschnitt: { x, y, breit } } : {}), ...(hell !== 1 ? { hell } : {}) });
	const plan = unterwegs_lesbar({ ...alt, personen });
	if (!plan) throw new EingabeFehler('Der Ausschnitt oder die Helligkeit passt nicht. Setze das Bild zurück.');
	return plan;
}

function ort(feld: Feld, alt: Unterwegsplan | null, weg: boolean) {
	if (!alt) throw new EingabeFehler('Wähle zuerst aus, wer an der Wand zu sehen ist.');
	const orte = new Map(Object.entries(alt.orte ?? {}));
	const id = feld('id');
	if (id && !orte.has(id)) throw veraltet();
	if (weg) {
		if (!orte.delete(id)) throw veraltet();
	} else {
		const zone = id || feld('zone');
		const name = feld('name');
		if (!zone || (!id && zone.length > 255)) throw new EingabeFehler('Gib den Namen der Zone aus Home Assistant ein.');
		if (!id && orte.has(zone)) throw new EingabeFehler('Für diesen Ort gibt es schon einen Namen. Tippe auf den Eintrag, um ihn zu ändern.');
		if (!name || name.length > ORTSLAENGE) throw new EingabeFehler(`Gib einen Namen mit höchstens ${ORTSLAENGE} Zeichen ein.`);
		orte.set(zone, name);
		if (orte.size > ORTE_HOECHSTENS) throw new EingabeFehler(`Hus kann sich höchstens ${ORTE_HOECHSTENS} Ortsnamen merken.`);
	}
	return { personen: alt.personen, ...(orte.size ? { orte: Object.fromEntries(orte) } : {}) };
}

function aendern(art: string, feld: Feld, weg: boolean, { bisher, wahl }: Awaited<ReturnType<typeof bildschirme_lesen>>) {
	if (!weg && haus().leitung !== 'ja') throw new EingabeFehler('Hus hat keine Verbindung zu Home Assistant. Versuche es nach dem Verbinden erneut.');
	if (art === 'unterwegs') return person(feld, wahl, bisher.unterwegs, weg);
	if (art === 'ort') return ort(feld, bisher.unterwegs, weg);
	if (art === 'auto') return weg ? null : auto(feld, wahl, bisher.auto);
	if (art !== 'muell') throw new EingabeFehler('Diese Einstellung kennt Hus nicht.');
	if (weg) return null;
	const entity = quelle(wahl.muell, feld('entity'), bisher.muell?.entity, 'diesen Sensor oder Schalter');
	const m = muell_lesbar({ entity, bei: feld('bei') || 'on' });
	if (!m) throw new EingabeFehler('Wähle den Schalter und den Zustand, der „draußen“ bedeutet.');
	return m;
}

/** Nur die eigene letzte Entfernung zurückholen, solange niemand den Bereich geändert hat. */
const entfernt = new Map<string, { nr: string; bis: number; bereich: Bereich; alt: string; danach: string }>();

export const bildschirme_sichern = (form: FormData, wer: string) => nacheinander(async () => {
	let nr: string | undefined;
	await neu_bauen(async () => {
		const stand = await bildschirme_lesen();
		if (form.has('zurueck')) {
			const z = entfernt.get(wer);
			if (!z || z.nr !== form.get('zurueck') || z.bis < Date.now()) throw new EingabeFehler('Diese Auswahl lässt sich nicht mehr zurückholen.');
			if (JSON.stringify(stand.bisher[z.bereich]) !== z.danach) throw new EingabeFehler('Die Auswahl hat sich inzwischen geändert. Die neue Auswahl bleibt bestehen.');
			await einstellung_setzen(z.bereich, z.alt);
			entfernt.delete(wer);
			return;
		}
		const feld = (name: string) => String(form.get(name) ?? '').trim();
		const art = feld('art');
		const bereich = art === 'auto' || art === 'muell' ? art : 'unterwegs';
		const weg = form.get('entfernen') === 'ja';
		const alt = JSON.stringify(stand.bisher[bereich]);
		if (form.get('vorher') !== alt || (weg && !stand.bisher[bereich])) throw veraltet();
		const neu = aendern(art, feld, weg, stand);
		await einstellung_setzen(bereich, neu ? JSON.stringify(neu) : null);
		if (weg) {
			nr = randomUUID();
			const jetzt = Date.now();
			for (const [id, z] of entfernt) if (z.bis < jetzt) entfernt.delete(id);
			entfernt.set(wer, { nr, bis: jetzt + 10 * 60_000, bereich, alt, danach: JSON.stringify(neu) });
		}
	});
	return { ok: true, nr };
});
