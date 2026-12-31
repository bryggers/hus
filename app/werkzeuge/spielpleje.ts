/**
 * Ein nachgespieltes Pleje, so weit Hus es sieht: die Aktionen, die seine Integration in Home Assistant mitbringt
 * (`pleje.get_tasks` und die anderen), mit dem Aufbau aus Plejes `docs/api.md`. Dieselben Geräte wie im Spielhaus, dazu welche,
 * die es dort nicht gibt, und eins, das für alle Fenster steht.
 */
type Roh = Record<string, unknown>;
type Stand = 'ueberfaellig' | 'woche' | 'bald' | 'spaeter' | 'unbekannt';
type Aufgabe = Roh & { id: number; titel: string; stand: Stand; text: string };
export type Spielpleje = {
	aufgaben: Aufgabe[];
	material: Roh[];
	/** Pleje ist nicht zu erreichen: Die Integration meldet dann einen Fehler. */
	weg: boolean;
	/** Der jüngste Eintrag. */
	readonly zuletzt: number;
	antworten: (aktion: string, daten: Roh) => Roh;
};

const fehler = (code: string, text: string, translation_key?: string) => Object.assign(new Error(text), { code, translation_key });
/** So kommt es an, wenn Pleje selbst ablehnt (400, 404, 409), und nur dann. */
const abgelehnt = (text: string) => fehler('service_validation_error', `Validation error: Pleje reports: ${text}`, 'api_error');

export function spielpleje(): Spielpleje {
	const [WASCH, KAFFEE, MAEHER, TOR, FENSTER] = [
		{ id: 3, name: 'Waschmaschine', art: 'waschmaschine' },
		{ id: 1, name: 'Kaffeemaschine', art: 'kaffee' },
		{ id: 10, name: 'Mähroboter Rasmus', art: 'maeher' },
		{ id: 9, name: 'Garagentor', art: 'garagentor' },
		{ id: 27, name: 'Fenster', art: 'fenster' }
	];
	const aufgabe = (id: number, geraet: Roh, raum: string, titel: string, stand: Stand, text: string, rhythmus: string, mehr: Roh = {}): Aufgabe => ({
		id, titel, art: 'intervall', wichtig: false, geraet, raum, stand, faellig_am: null, tage: null, text, rhythmus, letzte: null, verschoben: false, notiz: null, material: null, auslassbar: true, pfad: `/geraete/${geraet.id}`, ...mehr
	});
	const posten = (id: number, name: string, bestand: number | null, mehr: Roh = {}): Roh => ({ id, name, bestand, einheit: null, geraet: null, zaehler: null, erinnern_ab: null, auf_der_liste: null, fehlt: 0, unterwegs: [], aufgaben: [], teilenummer: null, url: null, ...mehr });
	const nennen = ({ id, name }: Roh) => ({ id, name });

	const p: Spielpleje = {
		weg: false,
		get zuletzt() {
			return nr;
		},
		// Das Dringende zuerst, wie Pleje sie schickt.
		aufgaben: [
			aufgabe(31, WASCH, 'Hauswirtschaft', 'Flusensieb reinigen', 'ueberfaellig', 'jetzt', 'alle 40 Läufe', { art: 'laeufe', auslassbar: false }),
			aufgabe(41, FENSTER, 'Ganzes Haus', 'Dichtungen pflegen', 'ueberfaellig', 'seit 12 Tagen', 'jährlich', { tage: -12 }),
			aufgabe(51, MAEHER, 'Garten', 'Messer tauschen', 'woche', 'noch 3 Stunden', 'Zähler aus HA', { art: 'zaehler', auslassbar: false }),
			aufgabe(32, WASCH, 'Hauswirtschaft', 'Trommel reinigen', 'spaeter', 'in 7 Wochen', 'vierteljährlich'),
			aufgabe(61, TOR, 'Garage', 'Laufschienen fetten', 'spaeter', 'im Mai', 'jährlich'),
			aufgabe(11, KAFFEE, 'Küche', 'Entkalken', 'spaeter', 'noch 84 Getränke', 'Zähler aus HA', { art: 'zaehler', auslassbar: false, material: { id: 7, name: 'Entkalkungstabs', menge: 1, bestand: 3, unterwegs: 0, fehlt: 0 } })
		],
		material: [
			posten(7, 'Entkalkungstabs', 3, { aufgaben: [{ titel: 'Entkalken', geraet: 'Kaffeemaschine' }] }),
			posten(8, 'Waschmittel', 14, { einheit: 'Waschladungen', geraet: nennen(WASCH), zaehler: 'sensor.waschmaschine_laeufe', erinnern_ab: 6, auf_der_liste: false }),
			posten(9, 'Fensterdichtung', null)
		],
		antworten(aktion, daten) {
			if (p.weg) throw fehler('home_assistant_error', 'Pleje does not answer.', 'cannot_connect');
			if (aktion === 'get_tasks') return { heute: new Date().toISOString().slice(0, 10), aufgaben: structuredClone(p.aufgaben) };
			if (aktion === 'get_material') return { material: structuredClone(p.material) };
			if (aktion === 'complete_task') {
				const a = p.aufgaben.find((x) => x.id === daten.task_id);
				if (!a) throw abgelehnt('Diese Aufgabe gibt es nicht.');
				eintraege.set(++nr, { a, davor: { stand: a.stand, text: a.text } });
				Object.assign(a, { stand: 'spaeter', text: 'erledigt' });
				return { erledigt_id: nr, titel: a.titel, am: new Date().toISOString().slice(0, 10), naechste: { stand: a.stand, faellig_am: null, tage: null, text: a.text }, material: null };
			}
			if (aktion === 'undo_completion') {
				const e = eintraege.get(Number(daten.completion_id));
				if (!e) throw abgelehnt('Das war schon weg.');
				eintraege.delete(Number(daten.completion_id));
				Object.assign(e.a, e.davor);
				return { id: daten.completion_id, zurueckgenommen: true };
			}
			throw fehler('not_found', `Action pleje.${aktion} not found`);
		}
	};
	let nr = 700;
	const eintraege = new Map<number, { a: Aufgabe; davor: Roh }>();
	return p;
}
