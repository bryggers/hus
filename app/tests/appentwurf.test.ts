/**
 * Aussuchen und sichern (lib/appentwurf.svelte.ts): Was hier jemand tippt, geht nie still verloren, und was jemand anders sichert, auch nicht.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Antwort, Appentwurf, Vorher } from '#lib/appentwurf.svelte';
import { gleich, setzen, type App, type Apps, type Appwahl } from '#lib/apps';
import { im_browser } from './browser';
import { AUSGESUCHT, GEDULD, gewuerfelt, type Wuerfel } from './zufall';

const browser = im_browser();
let Klasse: typeof Appentwurf;
let SCHNELLER: string;
beforeAll(async () => void ({ Appentwurf: Klasse, SCHNELLER } = await browser.laden<{ Appentwurf: typeof Appentwurf; SCHNELLER: string }>('/src/lib/appentwurf.svelte.ts')));
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const w = (gross: string[], klein: string[] = []): Appwahl => ({ gross, klein });
const LEER = w([]);
const nach = (ms: number) => new Promise<void>((f) => setTimeout(f, ms));
const warten = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Was der Server antwortet, und was dort danach gilt. */
const nimmt = (wahl: Appwahl, stand = 2): Antwort => ({ ok: true, daten: { genommen: true, wahl, stand } });
const lehnt_ab = (wahl: Appwahl, stand = 2): Antwort => ({ ok: true, daten: { genommen: false, wahl, stand } });
const KEINE: Antwort = { ok: false, fehler: 'Keine Verbindung zu Hus.', unklar: true };

/** Ein Blatt auf seiner Seite. Die erfährt etwas über die Leitung (`sagt`) oder aus einer Antwort, beides wie in lib/live.svelte.ts. */
function blatt(anfang: Appwahl = LEER) {
	let apps: Apps = { bekannt: [], wahl: anfang, stand: 1 };
	let voraus = 0;
	const e = new Klasse(() => apps);
	const antwort = ({ wahl, stand }: Pick<Apps, 'wahl' | 'stand'>) => {
		if (stand >= apps.stand) [apps, voraus] = [{ ...apps, wahl, stand }, stand];
	};
	const gesendet: [Appwahl, Vorher][] = [];
	return {
		e,
		antwort,
		gesendet,
		stand: () => apps.stand,
		sagt: (wahl: Appwahl, stand = apps.stand + 1, bekannt: App[] = apps.bekannt) => {
			if (stand < voraus) apps = { ...apps, bekannt };
			else [apps, voraus] = [{ bekannt, wahl, stand }, 0];
		},
		tippt: (...ids: string[]) => ids.forEach((id) => e.stellen(setzen(e.wahl, id, null)!)),
		/** Wie in AppBlatt.svelte: Was der Server antwortet, weiß gleich die ganze Seite. */
		sichert: (ms: number, a: Antwort) =>
			e.sichern(async (...x) => {
				gesendet.push(x);
				await nach(ms);
				if (a.ok) antwort(a.daten);
				return a;
			})
	};
}

describe('Das Blatt', () => {
	it('zeigt, was gespeichert ist, und zieht mit, solange hier niemand etwas ändert', () => {
		const { e, sagt } = blatt(w(['1']));
		expect([e.wahl, e.geaendert, e.ueberholt]).toEqual([w(['1']), false, false]);
		sagt(w(['2']));
		expect([e.wahl, e.geaendert, e.ueberholt]).toEqual([w(['2']), false, false]);
	});
	it('behält, was hier jemand tippt, und sagt es, wenn jemand anders schneller war', () => {
		const { e, sagt, tippt } = blatt(w(['1']));
		tippt('2');
		expect([e.wahl, e.geaendert, e.ueberholt]).toEqual([w(['1', '2']), true, false]);
		// Ein neues Bild ist keine Änderung.
		sagt(w(['1']), 1, [{ id: '9', name: 'Neun' }]);
		expect(e.ueberholt).toBe(false);
		sagt(w(['3']));
		expect([e.wahl, e.geaendert, e.ueberholt]).toEqual([w(['1', '2']), true, true]);
		// Auch wenn es danach wieder aussieht wie davor: Es war jemand da.
		sagt(w(['1']));
		expect(e.ueberholt).toBe(true);
		e.verwerfen();
		expect([e.wahl, e.geaendert, e.ueberholt]).toEqual([w(['1']), false, false]);
	});
	it('ist wieder unverändert, sobald alles zurückgenommen ist, und zieht dann wieder mit', () => {
		const { e, sagt, tippt } = blatt(w(['1']));
		tippt('2', '2');
		expect(e.geaendert).toBe(false);
		sagt(w(['3']));
		expect([e.wahl, e.ueberholt]).toEqual([w(['3']), false]);
	});
	it('lernt Hus unterwegs eine Kennung, ist es dieselbe App, und niemand anders war es', async () => {
		const mit = [{ id: 'com.neu', name: 'Neu' }];
		const { e, sagt, tippt } = blatt(w(['Neu']));
		tippt('2');
		sagt(w(['com.neu']), 1, mit);
		expect([e.wahl, e.geaendert, e.ueberholt]).toEqual([w(['com.neu', '2']), true, false]);
		// Auch, wenn sie erst kommt, während es sichert.
		const f = blatt();
		f.tippt('Neu');
		const r = f.sichert(100, nimmt(w(['com.neu'])));
		f.sagt(LEER, 1, mit);
		expect(f.e.geaendert).toBe(false);
		await warten(100);
		expect(await r).toEqual({ fehler: null, fertig: true });
	});
});

describe('Sichern', () => {
	it('schickt mit, wovon die Seite weiß, und danach weiß sie das Neue', async () => {
		const { e, tippt, sichert, gesendet } = blatt(w(['1']));
		tippt('2');
		const r = sichert(100, nimmt(w(['1', '2'])));
		expect(gesendet).toEqual([[w(['1', '2']), { stand: 1, auch: [] }]]);
		// Unterwegs ist alles, was hier steht: Wer es jetzt zumacht, verliert nichts.
		expect([e.sendet, e.geaendert]).toEqual([true, false]);
		await warten(100);
		expect(await r).toEqual({ fehler: null, fertig: true });
		expect([e.sendet, e.gespeichert, e.geaendert]).toEqual([false, w(['1', '2']), false]);
	});
	it('wer dabei weitertippt oder etwas zurücknimmt, ist noch nicht fertig, und nichts davon geht verloren', async () => {
		for (const [tut, bleibt] of [['2', w(['1', '2'])], ['1', LEER]] as const) {
			const { e, tippt, sichert } = blatt();
			tippt('1');
			const r = sichert(300, nimmt(w(['1'])));
			await warten(100);
			tippt(tut);
			// Sonst ginge es mit „Abbrechen“ zu, ohne zu fragen.
			expect(e.geaendert).toBe(true);
			await warten(300);
			expect(await r).toEqual({ fehler: null, fertig: false });
			expect([e.wahl, e.gespeichert, e.geaendert, e.ueberholt]).toEqual([bleibt, w(['1']), true, false]);
		}
	});
	it('war jemand schneller, sagt es das beim ersten Mal, und erst das zweite ersetzt es', async () => {
		// Einmal weiß es die Seite schon, einmal erst der Server, weil die Leitung schweigt.
		for (const leitung of [true, false]) {
			const { e, sagt, tippt, sichert, gesendet } = blatt(w(['1']));
			tippt('2');
			if (leitung) sagt(w(['3']));
			const r = sichert(100, lehnt_ab(w(['3'])));
			await warten(100);
			expect(await r).toEqual({ fehler: SCHNELLER, fertig: false });
			expect(gesendet).toHaveLength(leitung ? 0 : 1);
			expect([e.wahl, e.gespeichert, e.ueberholt]).toEqual([w(['1', '2']), w(['3']), false]);
			const z = sichert(100, nimmt(w(['1', '2']), 3));
			expect(gesendet.at(-1)).toEqual([w(['1', '2']), { stand: 2, auch: [] }]);
			await warten(100);
			expect(await z).toEqual({ fehler: null, fertig: true });
		}
	});
	it('kam keine Antwort, ist es vielleicht gespeichert: Auch wer es zurücknimmt, muss es noch sichern', async () => {
		const { e, sagt, tippt, sichert, gesendet } = blatt(w(['1']));
		tippt('2');
		let r = sichert(100, KEINE);
		await warten(100);
		expect(await r).toEqual({ fehler: 'Keine Verbindung zu Hus.', fertig: false });
		expect([e.wahl, e.geaendert, e.ueberholt]).toEqual([w(['1', '2']), true, false]);
		tippt('2');
		// Eine Meldung von davor, etwa ein neues Bild, klärt nichts.
		sagt(w(['1']), 1, [{ id: '9', name: 'Neun' }]);
		expect([e.wahl, e.gespeichert, e.geaendert]).toEqual([w(['1']), w(['1']), true]);
		r = sichert(100, nimmt(w(['1']), 3));
		expect(gesendet[1]).toEqual([w(['1']), { stand: 1, auch: [w(['1', '2'])] }]);
		await warten(100);
		expect([await r, e.geaendert]).toEqual([{ fehler: null, fertig: true }, false]);
	});
	it('kam auf zwei keine Antwort, klärt die Meldung vom ersten das zweite nicht', async () => {
		const { e, sagt, tippt, sichert } = blatt(w(['1']));
		for (const id of ['2', '3']) {
			tippt(id);
			void sichert(100, KEINE);
			await warten(100);
		}
		sagt(w(['1', '2']));
		tippt('3');
		expect([e.wahl, e.gespeichert, e.geaendert]).toEqual([w(['1', '2']), w(['1', '2']), true]);
		sagt(w(['1', '2'], ['3']));
		expect([e.geaendert, e.ueberholt]).toEqual([true, false]);
	});
	it('lernt Hus inzwischen die Kennung, war es trotzdem niemand anders', async () => {
		const { e, sagt, tippt, sichert } = blatt();
		tippt('Neu');
		void sichert(100, KEINE);
		await warten(100);
		tippt('2');
		sagt(w(['com.neu']), 2, [{ id: 'com.neu', name: 'Neu' }]);
		expect([e.wahl, e.ueberholt]).toEqual([w(['com.neu', '2']), false]);
	});
	it('sieht das zweite wieder aus wie davor, ist damit nicht gesagt, dass es ankam', async () => {
		const { e, tippt, sichert, gesendet } = blatt(w(['1']));
		for (const id of ['2', '2']) {
			tippt(id);
			void sichert(100, KEINE);
			await warten(100);
		}
		expect([e.wahl, e.gespeichert, e.geaendert]).toEqual([w(['1']), w(['1']), true]);
		void sichert(100, nimmt(w(['1']), 3));
		expect(gesendet.at(-1)).toEqual([w(['1']), { stand: 1, auch: [w(['1', '2']), w(['1'])] }]);
	});
	it('sagt die Leitung, dass es doch ankam, war es niemand anders. Nimmt es danach jemand anders zurück, schon', async () => {
		const { e, sagt, tippt, sichert } = blatt(w(['1']));
		tippt('2');
		void sichert(100, KEINE);
		await warten(100);
		sagt(w(['1', '2']));
		expect([e.geaendert, e.ueberholt]).toEqual([false, false]);
		tippt('3');
		expect([e.wahl, e.ueberholt]).toEqual([w(['1', '2'], ['3']), false]);
		sagt(w(['1']));
		expect([e.wahl, e.ueberholt]).toEqual([w(['1', '2'], ['3']), true]);
	});
	it('geht es schief, steht alles noch da', async () => {
		const { e, tippt, sichert } = blatt(w(['1']));
		tippt('2');
		const r = sichert(100, { ok: false, fehler: 'Das ging nicht.' });
		await warten(100);
		expect(await r).toEqual({ fehler: 'Das ging nicht.', fertig: false });
		expect([e.wahl, e.geaendert, e.ueberholt, e.sendet]).toEqual([w(['1', '2']), true, false, false]);
	});
	it('geht das Blatt inzwischen zu und wieder auf, gehört die Antwort zum Entwurf davor', async () => {
		const { e, tippt, sichert } = blatt();
		tippt('1');
		const r = sichert(300, nimmt(w(['1'])));
		e.verwerfen();
		expect(e.geaendert).toBe(false);
		tippt('2');
		await warten(300);
		expect(await r).toEqual({ fehler: null, fertig: false });
		// Der neue weiß nichts vom ersten, also steht es da, statt dass „Sichern“ ihn still ersetzt.
		expect([e.wahl, e.gespeichert, e.ueberholt]).toEqual([w(['2']), w(['1']), true]);
	});
});

/** Zwei Leute, jeder an einem Fenster, und dazwischen kommt alles verspätet: Antworten, Meldungen, manches nie. */
describe('Gewürfelt', () => {
	const IDS = ['1', '2', '3', '4', '5'];
	const alle = (x: Appwahl) => [...x.gross, ...x.klein];
	const verschieden = (a: Appwahl, b: Appwahl) => IDS.filter((id) => alle(a).includes(id) !== alle(b).includes(id));

	async function abend(z: Wuerfel) {
		/** Alles, was je gespeichert war, und aus welchem Fenster und welcher Öffnung es kam. Der Stand ist die Nummer, ab eins gezählt. */
		const staende: { wahl: Appwahl; aus: string }[] = [{ wahl: LEER, aus: '' }];
		const jetzt = () => staende.at(-1)!.wahl;
		const gesehen = new Set<string>();
		const fehler: unknown[] = [];
		/** Ab und zu geht unterwegs etwas verloren. Am Ende nicht mehr. */
		let wackelt = true;
		/** `getippt`: was hier jemand hingestellt und noch nicht gesichert hat. `beruht`: der Stand, von dem die Person weiß. `davor`: was beim letzten Sichern gespeichert war, `gehoert`: welchen Stand die Antwort nannte. */
		const fenster = [0, 1].map((nr) => ({ ...blatt(), nr, oeffnung: 0, offen: false, tot: false, frei: 0, getippt: null as Appwahl | null, beruht: 0, unterwegs: null as Appwahl | null, davor: LEER, gehoert: 0, verloren: false }));
		type F = (typeof fenster)[number];
		const von = (f: F) => `${f.nr} ${f.oeffnung}`;
		/** Kommt der Reihe nach an. Ist die Leitung tot, kommt es mit dem ganzen Haus, sobald sie wieder steht. */
		const melden = (f: F) => {
			if (f.tot) return;
			const stand = staende.length;
			f.frei = Math.max(f.frei, Date.now() + z.ganz(0, z.mal(0.2) ? 2500 : 80));
			setTimeout(() => !f.tot && f.sagt(staende[stand - 1].wahl, stand), f.frei - Date.now());
		};
		/** Ginge es jetzt zu, wäre nichts verloren: Was hier steht, ist unterwegs, oder es stand am Server, seit von hier zuletzt etwas ankam. */
		const nichts_offen = (f: F) => {
			if (!f.getippt || f.unterwegs) return !f.getippt || gleich(f.getippt, f.unterwegs!);
			const zuletzt = staende.findLastIndex((s) => s.aus === von(f));
			return staende.some((s, i) => i >= zuletzt && gleich(s.wahl, f.getippt!));
		};
		const zu = (f: F) => ([f.offen, f.getippt] = [false, null]);
		const auf = (f: F) => {
			f.e.verwerfen();
			[f.offen, f.getippt, f.verloren] = [true, null, false];
			f.oeffnung++;
		};
		/** Wie in server/anpassen.ts. */
		async function server(f: F, aus: string, beruht: number, neu: Appwahl, { stand, auch }: Vorher): Promise<Antwort> {
			await nach(z.ganz(5, 400));
			if (wackelt && z.mal(0.08)) return (gesehen.add('kam nicht an'), KEINE);
			const steht_da = (x: Appwahl) => gleich(x, jetzt());
			const seither = staende.length - stand;
			const genommen = seither === 0 || steht_da(neu) || (seither > 0 && seither <= auch.length && auch.some(steht_da));
			if (!genommen) gesehen.add('abgelehnt');
			else if (!steht_da(neu)) {
				// Ersetzt wird nur, wovon die Person weiß, oder was von hier kam. Hat drüben jemand genau dasselbe gesichert, ist es dasselbe.
				const dort = staende.at(-1)!;
				if (!dort.aus.startsWith(`${f.nr} `) && !auch.some(steht_da)) {
					expect(staende.length, 'ersetzt still, was der andere gesichert hat').toBeLessThanOrEqual(beruht);
					if (dort.aus) gesehen.add('ersetzt');
				}
				staende.push({ wahl: neu, aus });
				for (const x of fenster) melden(x);
			}
			const daten = { genommen, wahl: jetzt(), stand: staende.length };
			await nach(z.ganz(5, 400));
			if (wackelt && z.mal(0.12)) return (gesehen.add('Antwort verloren'), KEINE);
			f.antwort(daten);
			f.gehoert = daten.stand;
			return { ok: true, daten };
		}
		async function sichern(f: F) {
			const [wahl, aus, beruht] = [f.e.wahl, von(f), f.beruht];
			if (!f.e.geaendert) return void (zu(f), gesehen.add('nichts zu tun'));
			if (gleich(wahl, f.e.gespeichert)) gesehen.add('nach verlorener Antwort zurückgenommen');
			[f.unterwegs, f.davor, f.verloren, f.gehoert] = [wahl, f.e.gespeichert, false, f.stand()];
			const r = await f.e.sichern((...x) => server(f, aus, beruht, ...x));
			f.unterwegs = null;
			// Vielleicht hat es inzwischen jemand zugemacht, und wieder auf.
			if (!f.offen || von(f) !== aus) return void expect(r.fertig && f.offen, 'schließt den nächsten Entwurf').toBe(false);
			if (r.fertig) {
				expect(f.getippt, 'geht zu, und das Letzte ist nicht dabei').toEqual(wahl);
				zu(f);
				gesehen.add('gesichert');
			} else if (r.fehler === null || r.fehler === SCHNELLER) {
				f.beruht = f.gehoert;
				gesehen.add(r.fehler === null ? 'dabei weitergetippt' : 'hört, dass jemand schneller war');
			} else f.verloren = true;
		}
		const tippen = (f: F, id: string) => {
			const neu = setzen(f.e.wahl, id, null)!;
			if (!f.getippt) f.beruht = f.stand();
			if (f.unterwegs && gleich(neu, f.davor)) gesehen.add('dabei zurückgenommen');
			f.e.stellen(neu);
			expect(f.e.wahl, 'steht nicht da').toEqual(neu);
			f.getippt = f.e.geaendert || f.e.sendet ? neu : null;
		};

		for (let i = 0; i < 120 && !fehler.length; i++) {
			const f = z.eins(fenster);
			const was = z.ganz(0, 99);
			if (!f.offen) {
				if (was < 60) auf(f);
			} else if (was < 55) {
				// Während es sichert und nach einer verlorenen Antwort gern genau das, was es wieder so macht wie davor: Das ging am leichtesten verloren.
				const zurueck = (f.unterwegs || f.verloren) && z.mal(0.6) ? verschieden(f.e.wahl, f.davor) : [];
				tippen(f, z.eins(zurueck.length ? zurueck : IDS));
			} else if (was < 78 && !f.e.sendet) void sichern(f).catch((e) => fehler.push(e));
			else if (was < 82) {
				gesehen.add(f.e.geaendert ? 'verworfen' : 'zugemacht');
				zu(f);
			} else if (was < 87) {
				f.tot = !f.tot;
				melden(f);
			} else if (was < 92) {
				// Ein neues Bild: Die Leitung nennt noch einmal, was gerade gilt.
				fenster.forEach(melden);
			}
			for (const x of fenster.filter((y) => y.offen)) {
				if (x.getippt) expect(x.e.wahl, 'verschwunden').toEqual(x.getippt);
				// Dann ginge es mit „Sichern“ zu, ohne etwas zu schicken, und mit „Abbrechen“, ohne zu fragen.
				if (!x.e.geaendert) expect(nichts_offen(x), 'gilt als gesichert und ist es nicht').toBe(true);
				if (x.e.ueberholt) expect(staende.slice(x.beruht).some((s) => s.aus !== von(x)), 'sagt zu Unrecht, jemand anders war es').toBe(true);
			}
			await warten(z.eins([0, 20, 100, 700]));
		}
		await warten(10_000);
		if (fehler.length) throw fehler[0];

		// Antwortet der Server, klappt es spätestens beim zweiten Mal, auch wenn die Leitung schweigt.
		wackelt = false;
		for (const f of fenster) {
			f.tot = true;
			auf(f);
			tippen(f, z.eins(IDS));
			const soll = f.e.wahl;
			for (let mal = 0; mal < 2 && f.offen; mal++) {
				void sichern(f).catch((e) => fehler.push(e));
				await warten(1000);
			}
			if (fehler.length) throw fehler[0];
			expect([f.offen, jetzt()], 'Sichern hängt').toEqual([false, soll]);
		}
		// Und am Ende wissen alle dasselbe.
		for (const f of fenster) {
			f.tot = false;
			melden(f);
			await warten(3000);
			f.e.verwerfen();
			expect(f.e.wahl, 'am Ende').toEqual(jetzt());
		}
		return gesehen;
	}

	it('geht nichts still verloren, und niemand ersetzt still, was der andere gesichert hat', { timeout: GEDULD }, async () => {
		const gesehen = new Set<string>();
		await gewuerfelt(60, async (z) => {
			for (const x of await abend(z)) gesehen.add(x);
		});
		// Sonst sagte der Test nichts: Jede Lage kam vor.
		if (!AUSGESUCHT) expect([...gesehen].sort()).toEqual(['Antwort verloren', 'abgelehnt', 'dabei weitergetippt', 'dabei zurückgenommen', 'ersetzt', 'gesichert', 'hört, dass jemand schneller war', 'kam nicht an', 'nach verlorener Antwort zurückgenommen', 'nichts zu tun', 'verworfen', 'zugemacht']);
	});
});
