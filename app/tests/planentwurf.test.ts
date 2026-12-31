/**
 * Zurechtrücken und sichern (lib/planentwurf.svelte.ts): Zu sehen ist es sofort, hinaus geht eins nach dem anderen, und was scheitert, reißt nichts mit. Der Server
 * hier rechnet wie der echte (lib/umraeumen.ts), nur antwortet er so spät und so schlecht, wie der Test es will.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { blaetter, type Grundriss } from '#lib/grundriss';
import type { Etage, Haus, Raum } from '#lib/haus';
import type { Antwort, Planentwurf } from '#lib/planentwurf.svelte';
import { als_plan, anordnung_aus, herausnehmen, tauschen, wand_ziehen, type Anordnung } from '#lib/planer';
import { eingesetzt, plan_von, SCHNELLER, umgezogen, type Plan } from '#lib/umraeumen';
import { im_browser } from './browser';
import { h, r } from './hilfe';

const browser = im_browser();
let Klasse: typeof Planentwurf;
beforeAll(async () => void ({ Planentwurf: Klasse } = await browser.laden<{ Planentwurf: typeof Planentwurf }>('/src/lib/planentwurf.svelte.ts')));
beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());
const warten = (ms: number) => vi.advanceTimersByTimeAsync(ms);

const EG: Etage = { id: 'eg', name: 'Unten', art: 'haus', rang: 0 };
const OG: Etage = { id: 'og', name: 'Oben', art: 'haus', rang: 1 };
const DACH: Etage = { id: 'dach', name: 'Dach', art: 'dach', rang: 90 };
const DRAUSSEN: Etage = { id: 'draussen', name: 'Draußen', art: 'draussen', rang: -90 };
const ETAGEN = [EG, OG, DACH, DRAUSSEN];
const auf = (etage: string, ...namen: string[]): Raum[] => namen.map((name, i) => r(name.toLowerCase(), { name, etage, rang: i }));
const RAEUME = [...auf('eg', 'Flur', 'Kueche', 'Bad', 'Wohnzimmer'), ...auf('og', 'Diele', 'Ida', 'Emil', 'Buero')];
const haus = (raeume: Raum[], grundriss: Grundriss | null, bau = 1): Haus => h([], raeume, { etagen: ETAGEN.filter((e) => raeume.some((x) => x.etage === e.id)), grundriss, bau });

type Laune = 'gut' | 'weg' | 'verschluckt' | string;
/** Eine Seite an einem Server. `sagt`: Das Haus kommt über die Leitung. */
function seite(anfang: Haus = haus(RAEUME, null), { ms = 100, von_selbst = true } = {}) {
	let [dort, hier] = [anfang, anfang];
	const laune: Laune[] = [];
	const gesendet: { aktion: string; felder: Record<string, string> }[] = [];
	const meldungen: string[] = [];
	const aendern = (neu: Haus) => (dort = { ...neu, bau: (dort.bau ?? 0) + 1 });
	const sagt = () => (hier = structuredClone(dort));
	const e: Planentwurf = new Klasse({
		haus: () => hier,
		etagen: () => ETAGEN,
		melden: (t) => void meldungen.push(t),
		nachladen: async () => void sagt(),
		senden: async (aktion, felder): Promise<Antwort> => {
			gesendet.push({ aktion, felder });
			const wie = laune.shift() ?? 'gut';
			await new Promise((f) => setTimeout(f, ms));
			if (wie === 'weg') return { ok: false, fehler: 'Keine Verbindung zu Hus.', unklar: true };
			if (wie !== 'gut' && wie !== 'verschluckt') return { ok: false, fehler: wie };
			const plaene = aktion === 'setzen' ? { [felder.etage]: JSON.parse(felder.plan) } : (JSON.parse(felder.plaene) as Record<string, Plan | null>);
			const davor = aktion === 'setzen' ? { [felder.etage]: JSON.parse(felder.davor) } : JSON.parse(felder.davor);
			for (const [x, p] of Object.entries(plaene)) if (JSON.stringify(plan_von(dort, x)) !== JSON.stringify(davor[x]) && JSON.stringify(plan_von(dort, x)) !== JSON.stringify(p)) return { ok: false, fehler: SCHNELLER };
			const war = dort.raeume.find((x) => x.id === felder.raum)?.etage;
			const dann = aktion === 'etage' ? umgezogen(dort, felder.raum, felder.etage, ETAGEN) : dort;
			aendern(Object.entries(plaene).reduce((x, [id, p]) => eingesetzt(x, id, p as Plan | null), dann));
			if (von_selbst) sagt();
			if (wie === 'verschluckt') return { ok: false, fehler: 'Hus antwortet nicht.', unklar: true };
			const etagen = aktion === 'etage' ? [war!, felder.etage, ...Object.keys(plaene)] : [felder.etage];
			return structuredClone({ ok: true as const, daten: { plaene: Object.fromEntries(etagen.map((x) => [x, plan_von(dort, x)])), bau: dort.bau! } });
		}
	});
	const p = (etage = 'eg'): Anordnung => anordnung_aus(blaetter(e.haus).find((b) => b.id === etage)!)!;
	return {
		e, p, laune, gesendet, meldungen, sagt, aendern,
		dort: () => dort,
		zieht: (tun: (p: Anordnung) => Anordnung, etage = 'eg') => e.setzen(etage, als_plan(tun(p(etage)))),
		/** Was auf einer Etage liegt, hier und gesichert. */
		liegt: (etage = 'eg') => [e.haus, dort].map((x) => anordnung_aus(blaetter(x).find((b) => b.id === etage)!))
	};
}
const breiter = (id: string, um = 0.3) => (p: Anordnung) => wand_ziehen(p, id, 'o', um);

describe('Eine Änderung', () => {
	it('ist sofort zu sehen, geht einmal hinaus und bleibt, wenn das Haus sie dann selbst nennt', async () => {
		const s = seite();
		const soll = breiter('kueche')(s.p());
		s.zieht(breiter('kueche'));
		expect([s.p(), s.gesendet.length, s.dort().grundriss]).toEqual([soll, 1, null]);
		await warten(200);
		expect(s.liegt()).toEqual([soll, soll]);
		s.e.nachsehen();
		expect(s.e.haus).toBe(s.e.haus);
		expect([s.gesendet.length, s.meldungen]).toEqual([1, []]);
	});
	it('kommt das Haus spät, springt nichts zurück', async () => {
		const s = seite(undefined, { von_selbst: false });
		s.zieht(breiter('kueche'));
		const soll = s.p();
		await warten(200);
		s.e.nachsehen();
		expect(s.p()).toEqual(soll);
		s.sagt();
		s.e.nachsehen();
		expect(s.p()).toEqual(soll);
	});
	it('wer schnell schiebt, schickt den letzten Stand, nicht jeden dazwischen', async () => {
		const s = seite();
		for (let i = 0; i < 5; i++) s.zieht(breiter('kueche', 0.1));
		const soll = s.p();
		await warten(500);
		expect([s.gesendet.length, ...s.liegt()]).toEqual([2, soll, soll]);
		expect(s.e.schritte).toHaveLength(5);
	});
	it('eine, die nichts ändert, geht nicht hinaus und steht nicht im Verlauf', async () => {
		const s = seite();
		s.zieht(breiter('kueche'));
		await warten(200);
		s.zieht((p) => p);
		expect([s.gesendet.length, s.e.schritte.length]).toEqual([1, 1]);
	});
});

describe('Rückgängig', () => {
	it('geht Schritt für Schritt zurück, auch über Etagen und Umzüge hinweg, bis alles so gesichert ist wie am Anfang', async () => {
		const zeilen = { zeilen: ['kueche flur wohnzimmer', 'bad flur wohnzimmer'], hoehen: [2, 1] };
		for (const anfang of [null, { etagen: { eg: zeilen } }, { himmel: { norden: 3 }, etagen: { eg: { raeume: { ...als_plan(seite().p()).raeume, weg: { feld: [[0.3, 30, 4, 2]] as [number, number, number, number][] } } } } }]) for (const ms of [0, 100]) {
			const s = seite(haus(RAEUME, anfang));
			const staende: Haus[] = [s.dort()];
			const schritt = async (tun: () => void) => (tun(), ms && (await warten(200)), staende.push(s.e.haus));
			await schritt(() => s.zieht(breiter('kueche')));
			await schritt(() => s.zieht((p) => tauschen(p, 'ida', 'emil'), 'og'));
			await schritt(() => s.e.umziehen('kueche', 'og'));
			await schritt(() => s.zieht((p) => wand_ziehen(p, 'kueche', 'n', 0.4), 'og'));
			await schritt(() => s.e.umziehen('ida', 'dach'));
			await schritt(() => s.e.umziehen('bad', 'draussen'));
			await schritt(() => s.e.setzen('eg', null));
			await warten(3000);
			expect(s.e.schritte).toHaveLength(7);
			for (let i = staende.length - 2; i >= 0; i--) {
				s.e.zuruecknehmen();
				expect([s.e.haus.grundriss?.etagen ?? {}, s.e.haus.raeume, s.e.haus.etagen], `Schritt ${i}`).toEqual([staende[i].grundriss?.etagen ?? {}, staende[i].raeume, staende[i].etagen]);
				if (ms) await warten(200);
			}
			await warten(3000);
			expect([s.dort().grundriss?.etagen ?? {}, s.dort().raeume, s.meldungen]).toEqual([anfang?.etagen ?? {}, RAEUME, []]);
			expect(s.e.schritte).toEqual([]);
		}
	});
	it('auch wenn das Haus so spät kommt, dass es noch aussieht wie vor dem Hin und Her', async () => {
		const s = seite(undefined, { von_selbst: false });
		s.zieht(breiter('kueche'));
		await warten(200);
		s.sagt();
		s.e.nachsehen();
		const soll = s.p();
		// Hin, oben etwas, und zurück: Die Leitung schweigt die ganze Zeit.
		s.zieht((p) => tauschen(p, 'flur', 'bad'));
		s.zieht(breiter('ida'), 'og');
		await warten(300);
		const oben = s.p('og');
		s.zieht((p) => tauschen(p, 'flur', 'bad'));
		await warten(300);
		expect([s.p(), s.p('og'), s.e.schritte.length]).toEqual([soll, oben, 4]);
		s.e.nachsehen();
		expect([s.p(), s.p('og')]).toEqual([soll, oben]);
		s.sagt();
		s.e.nachsehen();
		expect([s.p(), s.p('og'), s.e.schritte.length]).toEqual([soll, oben, 4]);
	});
	it('und wenn Hus dazwischen neu startet und wieder von vorn zählt', async () => {
		const s = seite(haus(RAEUME, null, 50), { von_selbst: false });
		s.zieht(breiter('kueche'));
		await warten(200);
		const soll = s.p();
		s.aendern({ ...s.dort() });
		s.dort().bau = 2;
		s.sagt();
		s.e.nachsehen();
		expect([s.p(), s.e.schritte.length]).toEqual([soll, 1]);
		s.aendern({ ...eingesetzt(s.dort(), 'eg', null) });
		s.sagt();
		expect(s.liegt()[0]).toEqual(s.liegt()[1]);
	});
	it('sagt, auf welcher Etage es war', async () => {
		const s = seite();
		s.zieht(breiter('ida'), 'og');
		s.e.umziehen('kueche', 'og');
		await warten(500);
		expect([s.e.zuruecknehmen(), s.e.zuruecknehmen(), s.e.zuruecknehmen()]).toEqual(['eg', 'og', null]);
	});
	it('ein Umzug nimmt dem Verlauf davor nichts, und zurück liegt der Raum wieder an seinem Platz', async () => {
		const s = seite();
		s.zieht((p) => tauschen(p, 'kueche', 'bad'));
		await warten(200);
		const davor = s.p();
		s.e.umziehen('kueche', 'og');
		await warten(200);
		expect(s.p()).toEqual(herausnehmen(davor, 'kueche'));
		expect(s.e.schritte).toHaveLength(2);
		s.e.zuruecknehmen();
		await warten(200);
		expect(s.liegt()).toEqual([davor, davor]);
		expect(s.e.schritte).toHaveLength(1);
	});
	it('scheitert es, steht es wieder zur Wahl', async () => {
		const s = seite();
		s.zieht(breiter('kueche'));
		await warten(200);
		const soll = s.p();
		s.laune.push('Hus startet gerade.');
		s.e.zuruecknehmen();
		await warten(200);
		expect([s.p(), s.e.schritte.length, s.meldungen]).toEqual([soll, 1, ['Hus startet gerade. Es gilt wieder, was gesichert war.']]);
	});
});

describe('Scheitert eine Sicherung', () => {
	it('geht die wartende auf einer anderen Etage trotzdem hinaus', async () => {
		const s = seite();
		const [eg, og] = [s.p(), s.p('og')];
		s.laune.push('weg');
		s.zieht(breiter('kueche'));
		await warten(50);
		s.zieht((p) => tauschen(p, 'ida', 'emil'), 'og');
		await warten(500);
		expect(s.liegt()).toEqual([eg, eg]);
		expect(s.liegt('og')).toEqual([tauschen(og, 'ida', 'emil'), tauschen(og, 'ida', 'emil')]);
		expect([s.meldungen, s.gesendet.length]).toEqual([['Keine Verbindung zu Hus. Es gilt wieder, was gesichert war.'], 2]);
		// Zurücknehmen lässt sich nur, was noch gilt.
		expect(s.e.schritte.map((x) => Object.keys(x.davor))).toEqual([['og']]);
	});
	it('geht mit, was danach auf derselben Etage geschah, und der Verlauf davor bleibt', async () => {
		const s = seite();
		s.zieht(breiter('kueche', 0.1));
		await warten(200);
		const fest = s.p();
		s.laune.push('weg');
		s.zieht(breiter('kueche', 0.1));
		await warten(50);
		s.zieht(breiter('kueche', 0.1));
		const soll = s.p();
		await warten(500);
		expect([...s.liegt(), s.meldungen]).toEqual([soll, soll, []]);
		expect(s.e.schritte).toHaveLength(3);
		s.laune.push('Hus ist gerade voll.');
		s.zieht(breiter('kueche', 0.1));
		await warten(500);
		expect([...s.liegt(), s.e.schritte.length]).toEqual([soll, soll, 3]);
		for (let i = 0; i < 2; i++) s.e.zuruecknehmen();
		await warten(500);
		expect(s.liegt()).toEqual([fest, fest]);
	});
	it('kam sie nur ohne Antwort durch, merkt die Seite es und streitet nicht mit sich selbst', async () => {
		const s = seite(undefined, { von_selbst: false });
		s.laune.push('verschluckt');
		s.zieht(breiter('kueche', 0.1));
		await warten(50);
		s.zieht(breiter('kueche', 0.1));
		const soll = s.p();
		await warten(500);
		expect([...s.liegt(), s.meldungen, s.e.schritte.length]).toEqual([soll, soll, [], 2]);
	});
	it('kam ein Umzug nicht durch, steht der Raum wieder auf seiner Etage, und was dort danach geschah, gilt', async () => {
		const s = seite();
		s.zieht(breiter('kueche', 0.1));
		await warten(200);
		s.laune.push('weg');
		s.e.umziehen('bad', 'og');
		await warten(50);
		s.zieht(breiter('kueche', 0.1));
		await warten(500);
		expect(s.meldungen).toHaveLength(1);
		for (const x of [s.e.haus, s.dort()]) expect(blaetter(x).map((b) => b.zimmer.map((z) => z.id).sort())).toEqual([['bad', 'flur', 'kueche', 'wohnzimmer'], ['buero', 'diele', 'emil', 'ida']]);
	});
});

describe('Ein anderes Gerät und Home Assistant', () => {
	const anders = (s: ReturnType<typeof seite>, tun: (p: Anordnung) => Anordnung, etage = 'eg') => s.aendern(eingesetzt(s.dort(), etage, als_plan(tun(anordnung_aus(blaetter(s.dort()).find((b) => b.id === etage)!)!))));
	it('was dort geschieht, steht hier auch, und dahinter lässt sich nichts zurücknehmen', async () => {
		const s = seite();
		s.zieht(breiter('kueche'));
		s.zieht(breiter('ida'), 'og');
		await warten(500);
		anders(s, (p) => tauschen(p, 'kueche', 'bad'));
		s.sagt();
		s.e.nachsehen();
		expect(s.liegt()[0]).toEqual(s.liegt()[1]);
		expect(s.e.schritte.map((x) => Object.keys(x.davor))).toEqual([['og']]);
	});
	it('auch wenn dort jemand genau das zurücknimmt, was hier eben geschah, und niemand den Stand dazwischen sah', async () => {
		const s = seite(undefined, { von_selbst: false });
		const davor = s.p();
		s.zieht(breiter('kueche'));
		await warten(200);
		s.aendern(eingesetzt(s.dort(), 'eg', null));
		s.sagt();
		expect(s.p()).toEqual(davor);
		s.e.nachsehen();
		expect([s.p(), s.e.schritte]).toEqual([davor, []]);
	});
	it('war dort jemand schneller, gilt das, und es steht da', async () => {
		const s = seite(undefined, { von_selbst: false });
		anders(s, (p) => tauschen(p, 'kueche', 'bad'));
		s.zieht(breiter('kueche'));
		await warten(200);
		expect(s.liegt()[0]).toEqual(s.liegt()[1]);
		expect(s.meldungen).toEqual([`${SCHNELLER} Es gilt wieder, was gesichert war.`]);
	});
	it('auch wer schon zieht, wenn es ankommt, überschreibt es nicht', async () => {
		const s = seite();
		const [stand, p] = [s.e.stand('eg'), s.p()];
		anders(s, (q) => tauschen(q, 'kueche', 'bad'));
		s.sagt();
		s.e.setzen('eg', als_plan(tauschen(p, 'flur', 'wohnzimmer')), stand);
		expect([s.gesendet, s.meldungen.length]).toEqual([[], 1]);
		expect(s.liegt()[0]).toEqual(s.liegt()[1]);
	});
	it('kommt ein Raum dazu, geht einer weg oder zieht um, stimmt der Plan sofort, auch mit einer Änderung, die noch unterwegs ist', async () => {
		for (const ms of [0, 200]) {
			const s = seite();
			s.zieht(breiter('kueche'));
			await warten(ms);
			const ids = () => blaetter(s.e.haus).map((b) => b.zimmer.map((z) => (z.raum ? z.id : `(${z.id})`)).sort());
			const raeume = (f: (l: Raum[]) => Raum[]) => (s.aendern(haus(f(s.dort().raeume), s.dort().grundriss)), s.sagt(), s.e.nachsehen());
			raeume((l) => [...l, r('speis', { name: 'Speis', etage: 'eg' })]);
			expect(ids()[0]).toEqual(['bad', 'flur', 'kueche', 'speis', 'wohnzimmer']);
			raeume((l) => l.filter((x) => x.id !== 'bad'));
			expect(ids()[0]).toEqual(['(bad)', 'flur', 'kueche', 'speis', 'wohnzimmer']);
			raeume((l) => l.map((x) => (x.id === 'kueche' ? { ...x, etage: 'og' } : x)));
			expect(ids()).toEqual([['(bad)', 'flur', 'speis', 'wohnzimmer'], ['buero', 'diele', 'emil', 'ida', 'kueche']]);
			s.zieht(breiter('flur'));
			await warten(500);
			expect([s.meldungen, Object.keys((plan_von(s.dort(), 'eg') as { raeume: object }).raeume).sort()]).toEqual([[], ['bad', 'flur', 'speis', 'wohnzimmer']]);
		}
	});
});
