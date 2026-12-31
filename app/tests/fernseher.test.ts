/** Das Licht eines Fernsehers im Grundriss, und wo außerdem steht, dass einer an ist. Dazu Bildschirme, von denen nur der Schein zu sehen ist. */
import { beforeAll, describe, expect, it } from 'vitest';
import { lichtkegel, nur_schein, REICHT } from '#lib/bildschirm';
import { drin, mehr, type Himmel, type Punkt, type Rechteck } from '#lib/flaechen';
import { blaetter, type PlanBildschirm } from '#lib/grundriss';
import type { Geraet, Haus } from '#lib/haus';
import { raum_stand } from '#lib/hausbild';
import { haus_um, type Tagesfilm } from '#lib/rueckblick';
import { aenderung_fuer_die_wand, fuer_die_wand } from '#lib/server/fuer_die_wand';
import { grundriss_fehler } from '#lib/server/grundriss_pruefen';
import { im_browser } from './browser';
import { g, h, r } from './hilfe';

const ecken = (d: string): Punkt[] => d.slice(1, -1).split('L').map((p) => p.split(' ').map(Number) as Punkt);
/** Auf den Zentimeter: Am Rand liegt ein Punkt mal eben davor, mal eben dahinter. */
const in_einem = (l: Rechteck[], p: Punkt) => l.some((f) => drin(mehr(f, 0.01), p));

describe('Sein Licht', () => {
	const zimmer: Rechteck[] = [[0, 0, 6, 5]];
	it('fällt von der Wand weg ins Zimmer, zu jeder Seite', () => {
		const steht: [Himmel, Rechteck, weit: Punkt][] = [['n', [2.5, 0, 1, 0.14], [3, 4.6]], ['s', [2.5, 4.86, 1, 0.14], [3, 0.4]], ['w', [0, 2, 0.14, 1], [4.6, 2.5]], ['o', [5.86, 2, 0.14, 1], [1.4, 2.5]]];
		for (const [wand, feld, weit] of steht) {
			const { d, mitte } = lichtkegel(feld, wand, zimmer);
			expect(in_einem([feld], mitte), wand).toBe(true);
			const l = ecken(d);
			expect(l.every((p) => in_einem(zimmer, p)), wand).toBe(true);
			// Der mittlere Strahl geht geradeaus und ein Stück weiter, als das Licht zu sehen ist.
			const gerade = l[(l.length - 1) / 2];
			expect(Math.hypot(gerade[0] - mitte[0], gerade[1] - mitte[1]), wand).toBeGreaterThan(REICHT);
			expect(Math.hypot(gerade[0] - weit[0], gerade[1] - weit[1]), wand).toBeLessThan(0.15);
		}
	});
	it('steht er schräg in der Ecke, fällt es quer durchs Zimmer', () => {
		for (const [ecke, x, y] of [['nw', 0.5, 0.5], ['no', 5.5, 0.5], ['so', 5.5, 4.5], ['sw', 0.5, 4.5]] as const) {
			const { d, mitte } = lichtkegel([x - 0.5, y - 0.07, 1, 0.14], ecke, zimmer);
			const l = ecken(d);
			const gerade = l[(l.length - 1) / 2];
			expect(l.every((p) => in_einem(zimmer, p)), ecke).toBe(true);
			// Zur Mitte hin, nach rechts oder links so weit wie nach oben oder unten.
			expect([Math.sign(gerade[0] - mitte[0]), Math.sign(gerade[1] - mitte[1])], ecke).toEqual([Math.sign(3 - x), Math.sign(2.5 - y)]);
			expect(Math.abs(gerade[0] - mitte[0]), ecke).toBeCloseTo(Math.abs(gerade[1] - mitte[1]), 2);
			expect(Math.hypot(...([l[0], l.at(-1)!] as [Punkt, Punkt]).reduce((a, b) => [a[0] - b[0], a[1] - b[1]])), 'so breit wie die Scheibe').toBeCloseTo(1, 1);
		}
	});
	it('endet an der Wand gegenüber', () => {
		const flur: Rechteck[] = [[0, 0, 6, 1.5]];
		expect(Math.max(...ecken(lichtkegel([2.5, 0, 1, 0.14], 'n', flur).d).map(([, y]) => y))).toBeCloseTo(1.5, 2);
	});
	it('kommt nicht um die Ecke', () => {
		// Unten breit, rechts oben ein Schlauch: Vom Fernseher links unten sieht man nur in dessen vorderes Stück.
		const winkel: Rechteck[] = [[0, 3, 7, 3], [4, 0, 3, 3]];
		const l = ecken(lichtkegel([2.6, 5.86, 1, 0.14], 's', winkel).d);
		expect(l.every((p) => in_einem(winkel, p))).toBe(true);
		const oben = l.filter(([, y]) => y < 2.95);
		expect(oben.length, 'durch die Öffnung geht es').toBeGreaterThan(0);
		// Der äußerste Strahl an der Ecke (4, 3) vorbei: Links von ihm liegt der Schlauch im Schatten.
		for (const [x, y] of oben) expect((x - 3.1) / (5.9 - y)).toBeGreaterThan((4 - 3.6) / (5.9 - 3) - 0.01);
	});
	it('fehlt, wenn er gar nicht im Zimmer steht', () => {
		const l = ecken(lichtkegel([9, 9, 1, 0.14], 'n', zimmer).d);
		expect(Math.max(...l.map(([, y]) => y)) - Math.min(...l.map(([, y]) => y))).toBeLessThan(0.01);
	});
});

describe('Im Raum', () => {
	const mit = (werte: object) => { const x = h([g('media_player.tv', 'tv', { raum: 'wohnen', ...werte })], [r('wohnen')]); return raum_stand(x, x.raeume[0]); };
	it('steht er im Schild, falls ihn der Plan nicht zeichnet, und wird vorgelesen', () => {
		expect(mit({ an: true })).toMatchObject({ laufend: ['fernseher'], vorlesen: expect.stringContaining('Fernseher an') });
	});
	it('aber nur, wenn er an ist und Hus es weiß', () => {
		for (const x of [mit({ an: false }), mit({ an: true, weg: true })]) expect([x.laufend, x.vorlesen]).toEqual([[], 'wohnen']);
	});
});

const film: Tagesfilm = { tag: '2026-12-24', von: 0, ende: 86_400, bis: 86_400, geraete: { 'media_player.tv': [[0, { an: true, weg: false }]] }, leuchten: {}, takt: 300, himmel: [], sonne: [], da: [[0, true]] };
it('Im Rückblick flimmert er nicht, nur weil heute gerade etwas läuft', () => {
	const damals = haus_um(h([g('media_player.tv', 'tv', { an: true, laeuft: true, lief: 5 })]), film, 3600).geraete['media_player.tv'];
	expect(damals).toMatchObject({ an: true, weg: false });
	expect([damals.laeuft, damals.lief]).toEqual([undefined, undefined]);
});

describe('Ein Bildschirm, von dem nur der Schein zu sehen ist', () => {
	/** Über der Tür in der Wand oben, er schaut nach unten. */
	const MONITOR: PlanBildschirm = { id: 'switch.monitor', ort: [2, 0.3], breite: 0.6, nach: 's' };
	const kueche: Rechteck[] = [[0.3, 0.3, 4, 6]];
	/** Dieselbe Küche aus zwei Teilen. Sie stoßen genau dort aneinander, wo er hängt. */
	const geteilt: Rechteck[] = [[0.3, 0.3, 1.7, 6], [2, 0.3, 2.3, 6]];

	it('fängt so breit an wie die Scheibe und fällt dorthin, wohin sie schaut', () => {
		for (const [nach, ort, von] of [['s', [2, 0.3], [[2.3, 0.3], [1.7, 0.3]]], ['n', [2, 6.3], [[1.7, 6.3], [2.3, 6.3]]], ['o', [0.3, 3], [[0.3, 2.7], [0.3, 3.3]]], ['w', [4.3, 3], [[4.3, 3.3], [4.3, 2.7]]]] as [Himmel, Punkt, Punkt[]][]) {
			const l = ecken(nur_schein({ ...MONITOR, nach, ort }, kueche).d);
			expect([l[0], l.at(-1)], nach).toEqual(von);
			expect(l.every((p) => in_einem(kueche, p)), nach).toBe(true);
			const [gerade, start] = [l[(l.length - 1) / 2], ort];
			expect(nach === 's' ? gerade[1] > start[1] : nach === 'n' ? gerade[1] < start[1] : nach === 'o' ? gerade[0] > start[0] : gerade[0] < start[0], nach).toBe(true);
		}
	});
	it('reicht im selben Verhältnis weniger weit als ein Fernseher, der im Plan rund einen Meter breit ist, und nie weiter', () => {
		expect([0.3, 0.6, 1, 1.6].map((breite) => nur_schein({ ...MONITOR, breite }, kueche).reicht / REICHT)).toEqual([0.3, 0.6, 1, 1].map((x) => expect.closeTo(x, 3)));
	});
	it('stoßen dort zwei Teile des Zimmers aneinander, fällt er wie in einem', () => {
		expect(nur_schein(MONITOR, geteilt).d).toBe(nur_schein(MONITOR, kueche).d);
		expect(lichtkegel([1.5, 0.3, 1, 0.14], 'n', geteilt).d, 'auch das Licht eines Fernsehers').toBe(lichtkegel([1.5, 0.3, 1, 0.14], 'n', kueche).d);
	});

	describe('im Plan', () => {
		const haus = (geraete: Geraet[], bildschirme = [MONITOR], feld = kueche): Haus => h(geraete, [r('kueche'), r('flur')], { etagen: [{ id: 'eg', name: 'Unten', art: 'haus', rang: 0 }], grundriss: { etagen: { eg: { raeume: { kueche: { feld }, flur: { feld: [[4.6, 0.3, 2, 6]] } }, tueren: [], fenster: [], moebel: [['fernseher', 1.5, 6.1, 1, 0.14, 's']], bildschirme } } } });
		const monitor = (mehr: Partial<Geraet> = {}) => g('switch.monitor', 'schalter', { raum: 'kueche', name: 'Infotafel', an: true, ...mehr });
		const tv = g('media_player.tv', 'tv', { raum: 'kueche', an: true, laeuft: true });
		const browser = im_browser();
		let scheine: (x: Haus, mehr?: object) => string[];
		beforeAll(async () => {
			const { render } = await browser.laden<typeof import('svelte/server')>('svelte/server');
			const { default: Blatt } = await browser.laden<{ default: never }>('/src/lib/components/Blatt.svelte');
			// Von jedem Schein, was von seiner Klasse zählt: leiser, bewegt.
			scheine = (x, mehr = {}) => [...render(Blatt, { props: { blatt: blaetter(x)[0], haus: x, ...mehr } } as never).body.matchAll(/class="schirmlicht([^"]*)"/g)].map(([, k]) => k.split(' ').filter((w) => /^(leiser|bewegt)$/.test(w)).join(' '));
		});

		it('leuchtet, solange er an ist und Hus es weiß: leiser als ein Fernseher und ohne Flimmern', () => {
			expect(scheine(haus([monitor()]))).toEqual(['leiser']);
			for (const l of [[monitor({ an: false })], [monitor({ weg: true })], []]) expect(scheine(haus(l))).toEqual([]);
		});
		it('ein laufender Fernseher im selben Zimmer bleibt, wie er war', () => {
			expect(scheine(haus([tv]))).toEqual(['bewegt']);
			expect(scheine(haus([tv, monitor()]))).toEqual(['bewegt', 'leiser']);
		});
		it('auch ein Fernseher geht, dann flimmert der Schein mit', () => {
			const projektor = g('media_player.projektor', 'tv', { raum: 'flur', an: true, laeuft: true });
			expect(scheine(haus([projektor], [{ id: 'media_player.projektor', ort: [5.6, 0.3], breite: 1, nach: 's' }]))).toEqual(['bewegt leiser']);
		});
		it('steht im selben Zimmer ein Fernseher, leuchtet der nicht mit, auch nicht an der Wand', () => {
			const projektor = g('media_player.projektor', 'tv', { raum: 'kueche', an: true, laeuft: true });
			const plan = [{ ...MONITOR, id: 'media_player.projektor' }];
			expect(scheine(haus([projektor], plan))).toEqual(['bewegt leiser']);
			expect(scheine(haus([projektor, tv], plan)), 'laufen beide, leuchten beide').toEqual(['bewegt', 'bewegt leiser']);
			expect(scheine(haus([projektor], plan), { an_der_wand: true }), 'wer als Mensch die Ansicht öffnet, hat das ganze Haus').toEqual([]);
			// Der Bildschirm bekommt den Plan ohne diesen Eintrag. Dort hülfe es nicht, ihn beim Zeichnen auszunehmen.
			const x = haus([projektor, tv], plan);
			expect(Object.keys(fuer_die_wand(x).geraete)).toEqual(['media_player.tv']);
			expect(aenderung_fuer_die_wand({ geraete: [projektor] }, x)).toBeNull();
			expect(aenderung_fuer_die_wand({ geraete: [tv] }, x)?.geraete?.map((y) => y.id)).toEqual(['media_player.tv']);
		});
		it('leuchtet auch, wo zwei Teile des Zimmers aneinanderstoßen', () => expect(scheine(haus([monitor()], [MONITOR], geteilt))).toEqual(['leiser']));
		it('stehen für denselben Schirm zwei Geräte da, leuchtet er einmal, solange eins davon an ist', () => {
			const zwei = [MONITOR, { ...MONITOR, id: 'media_player.monitor' }];
			const player = (an: boolean) => g('media_player.monitor', 'tv', { raum: 'flur', an });
			expect([scheine(haus([monitor(), player(true)], zwei)), scheine(haus([monitor({ an: false }), player(true)], zwei)), scheine(haus([monitor({ an: false }), player(false)], zwei))]).toEqual([['leiser'], ['leiser'], []]);
		});
		it('zeigt er auf eine Wand statt in ein Zimmer, bleibt es dunkel', () => expect(scheine(haus([monitor()], [{ ...MONITOR, nach: 'n' }]))).toEqual([]));
		it('an der Wand fehlt er: Dort ist es meist der, auf dem man das gerade liest', () => {
			expect(scheine(haus([tv, monitor()]), { an_der_wand: true })).toHaveLength(1);
			expect(scheine(haus([monitor()]), { an_der_wand: true })).toEqual([]);
		});
		it('wird im Satz seines Zimmers vorgelesen, bekommt aber kein Symbol im Schild', () => {
			const satz = (x: Haus) => x.raeume.map((y) => { const s = raum_stand(x, y); return [s.vorlesen, s.laufend]; });
			expect(satz(haus([monitor()]))).toEqual([['kueche, Infotafel an', []], ['flur', []]]);
			for (const l of [[monitor({ an: false })], [monitor({ weg: true })]]) expect(satz(haus(l))[0]).toEqual(['kueche', []]);
			expect(satz(haus([monitor()], [])), 'sonst ist er ein Schalter wie jeder andere').toEqual([['kueche', []], ['flur', []]]);
		});
		it('leuchtet im Rückblick, wann er damals an war, und nicht, weil er es jetzt ist', () => {
			const damals = (t: number, bildschirme = [MONITOR]) => haus_um(haus([monitor(), g('switch.kaffee', 'schalter', { an: true })], bildschirme), { ...film, geraete: { 'switch.monitor': [[3600, { an: true, weg: false }], [7200, { an: false, weg: false }]] } }, t);
			expect([1800, 5400, 9000].map((t) => scheine(damals(t)))).toEqual([[], ['leiser'], []]);
			expect(Object.keys(damals(5400).geraete).sort(), 'andere Schalter kennt der Film nicht').toEqual(['jemand', 'switch.monitor']);
			expect(Object.keys(damals(5400, []).geraete)).toEqual(['jemand']);
		});
	});

	it('in der Einrichtung braucht er alles vier, und sonst nichts', () => {
		const mit = (bildschirme: unknown) => grundriss_fehler({ etagen: { eg: { raeume: { a: { feld: [[0, 0, 3, 3]] } }, bildschirme } } });
		expect([mit([MONITOR]), mit([]), mit([MONITOR, { ...MONITOR, id: 'media_player.tv' }, { ...MONITOR, id: 'input_boolean.monitor' }])]).toEqual([null, null, null]);
		const { id: _i, ...ohne_id } = MONITOR;
		for (const falsch of [{}, [{}], [ohne_id], [{ ...MONITOR, id: 'monitor' }], [{ ...MONITOR, id: 'camera.kueche' }], [{ ...MONITOR, id: 'switch' }], [{ ...MONITOR, ort: [1] }], [{ ...MONITOR, breite: 0 }], [{ ...MONITOR, breite: 27 }], [{ ...MONITOR, nach: 'unten' }], [{ ...MONITOR, zoll: 27 }]]) expect(mit(falsch), JSON.stringify(falsch)).toContain('„bildschirme“');
	});
});
