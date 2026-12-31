/** Was Hus von selbst meldet: Klingel, Personen vor der Kamera, Türen und Pakete. Wann, wie oft, und wer es will. */
import { describe, expect, it } from 'vitest';
import { klingel_da, Wache, will, type Anlass, type Oeffnung } from '#lib/abwesend';
import { anwesenheit, type Da } from '#lib/haus';
import type { Stellung } from '#lib/haus';

describe('Ist jemand da?', () => {
	const [da, weg, unbekannt] = [{ da: true, weg: false }, { da: false, weg: false }, { da: false, weg: true }];
	it.each([
		['eine von zweien ist da', [da, weg], '1', 'jemand'],
		['alle weg', [weg, weg], '0', 'niemand'],
		['ohne Zone', [weg], undefined, 'niemand'],
		['die Zone schweigt', [weg], 'unavailable', 'niemand'],
		['ein Gast, den Hus nicht zeigt', [weg, weg], '1', 'jemand'],
		['von einer weiß es niemand, die andere ist weg', [weg, unbekannt], '0', 'wohl_niemand'],
		['von einer weiß es niemand, die andere ist da', [da, unbekannt], '0', 'jemand'],
		['von keiner weiß es jemand, etwa weil Home Assistant gerade startet', [unbekannt, unbekannt], '0', null],
		['Personen gibt es keine', [], '0', null]
	] as const)('%s', (_, personen, zone, ist) => expect(anwesenheit([...personen], zone)).toBe(ist));
});

/** 20. Dezember 2026, in Berlin. */
const um = (zeit: string) => Date.parse(`2026-12-20T${zeit.length === 5 ? `${zeit}:00` : zeit}+01:00`) / 1000;
const haustuer = (stand: Stellung | null): Oeffnung => ({ id: 'haustuer', lang: 'Haustür', stand, weg: stand === null });
const fenster = (stand: Stellung | null): Oeffnung => ({ id: 'ida', lang: 'Fenster Ida', stand, weg: stand === null });
const schuppen = (stand: Stellung | null): Oeffnung => ({ id: 'schuppen', lang: 'Tür Schuppen', stand, weg: stand === null, paket: 'im Schuppen', paket_tuer: 'der Schuppen' });
const tor = (stand: Stellung | null): Oeffnung => ({ id: 'tor', lang: 'Garagentor', stand, weg: stand === null, stumm: true });

/** Eine Wache, die alles geschlossen kennt. */
function haus() {
	const w = new Wache();
	w.sehen([haustuer('zu'), fenster('zu'), schuppen('zu'), tor('zu')], 'jemand', um('08:00'));
	const satz = (l: Anlass[]) => l.map((a) => [a.titel, a.text].filter(Boolean).join('. '));
	return {
		w,
		um: (zeit: string, o: Oeffnung, da: Da = 'niemand') => satz(w.sehen([o], da, um(zeit))),
		/** Es ist nur Zeit vergangen. */
		spaeter: (zeit: string, da: Da = 'niemand') => satz(w.sehen([], da, um(zeit))),
		klingel: (zeit: string, da: Da = 'niemand') => satz(w.klingel('klingel', da, um(zeit))),
		person: (zeit: string, da: Da = 'niemand', ort: string | undefined = 'im Garten') => ((r) => [r.bild, ...satz(r.anlaesse)])(w.person({ id: 'camera.garten', lang: 'Kamera Garten', ort }, da, 'Alle Türen sind zu.', um(zeit)))
	};
}
const AUF = 'Haustür geöffnet. Niemand ist zu Hause.';

describe('Eine Tür geht auf', () => {
	it('meldet sich sofort, das Schließen nicht', () => {
		const h = haus();
		expect(h.um('14:32:04', haustuer('offen'))).toEqual([AUF]);
		expect(h.um('14:32:05', haustuer('offen'))).toEqual([]);
		expect(h.um('14:32:20', haustuer('zu'))).toEqual([]);
	});
	it('kommt es erst viel später an, steht dabei, wann es war', () => {
		expect(haus().w.sehen([haustuer('offen')], 'niemand', um('14:32'))).toEqual([{ art: 'tueren', id: 'haustuer', titel: 'Haustür geöffnet', text: 'Niemand ist zu Hause.', spaet: 'Um 14:32 Uhr, als niemand zu Hause war.', um: um('14:32') }]);
	});
	it('geht dieselbe gleich wieder auf, ist es derselbe Besuch, nach zehn Minuten Ruhe ein neuer', () => {
		const h = haus();
		expect(h.um('14:32', haustuer('offen'))).toEqual([AUF]);
		for (const t of ['14:34', '14:43', '14:52']) {
			h.um(t, haustuer('zu'));
			expect(h.um(`${t}:30`, haustuer('offen')), t).toEqual([]);
		}
		h.um('14:53', haustuer('zu'));
		expect(h.um('15:03:31', haustuer('offen'))).toEqual([AUF]);
	});
	it('eine andere meldet sich für sich', () => {
		const h = haus();
		h.um('14:32', haustuer('offen'));
		expect(h.um('14:33', fenster('offen'))).toEqual(['Fenster Ida geöffnet. Niemand ist zu Hause.']);
	});
	it('gekippt ist nicht geöffnet, und geht ein gekipptes ganz auf, zählt das', () => {
		const h = haus();
		expect(h.um('14:32', fenster('gekippt'))).toEqual(['Fenster Ida gekippt. Niemand ist zu Hause.']);
		expect(h.um('14:50', fenster('offen'))).toEqual(['Fenster Ida geöffnet. Niemand ist zu Hause.']);
		expect(h.um('15:10', fenster('gekippt'))).toEqual([]);
	});
	it('nichts, solange jemand da ist oder niemand weiß, wer da ist', () => {
		for (const da of ['jemand', null] as const) expect(haus().um('14:32', haustuer('offen'), da)).toEqual([]);
	});
	it('stand sie schon offen, als der Letzte ging, ist nichts aufgegangen', () => {
		const h = haus();
		h.um('09:00', haustuer('offen'), 'jemand');
		expect(h.um('09:05', haustuer('offen'))).toEqual([]);
	});
	it('kommt zwischendurch jemand heim, ist es danach ein neuer Anlass', () => {
		const h = haus();
		h.um('09:00', haustuer('offen'));
		h.um('09:01', haustuer('zu'), 'jemand');
		expect(h.um('09:05', haustuer('offen'))).toEqual([AUF]);
	});
	it('fehlt von jemandem der Ort, sagt Hus es vorsichtiger', () => {
		const [a] = haus().w.sehen([haustuer('offen')], 'wohl_niemand', um('14:32'));
		expect([a.text, a.spaet]).toEqual(['Vermutlich ist niemand zu Hause.', 'Um 14:32 Uhr, als vermutlich niemand zu Hause war.']);
	});
	it('nach einem Aussetzer zählt, wie sie davor stand', () => {
		const h = haus();
		expect(h.um('14:32', haustuer(null))).toEqual([]);
		expect(h.um('14:33', haustuer('zu'))).toEqual([]);
		h.um('14:34', haustuer(null));
		expect(h.um('14:35', haustuer('offen'))).toEqual([AUF]);
	});
	it('kennt Hus sie noch nicht, etwa nach einem Neustart, ist sie nicht aufgegangen', () => {
		const w = new Wache();
		expect(w.sehen([haustuer('offen')], 'niemand', um('14:32'))).toEqual([]);
	});
});

describe('Ein Paket', () => {
	const PAKET = 'Paket im Schuppen. Um 15:59 Uhr geklingelt, danach ging der Schuppen kurz auf.';
	const SCHUPPEN = 'Tür Schuppen geöffnet. Niemand ist zu Hause.';
	it('geklingelt und die Tür kurz auf: eine Mitteilung, wenn sie wieder zu ist', () => {
		const h = haus();
		h.klingel('15:59:40');
		expect(h.um('16:00:17', schuppen('offen'))).toEqual([]);
		expect(h.um('16:00:20', schuppen('zu'))).toEqual([PAKET]);
		expect(h.um('16:05', schuppen('offen')), 'wer gleich noch einmal hineingeht, meldet sich nicht').toEqual([]);
	});
	it('bleibt sie offen, war es kein Bote', () => {
		const h = haus();
		h.klingel('15:59:40');
		h.um('16:00:17', schuppen('offen'));
		expect(h.w.naechste()).toBe(um('16:02:17'));
		expect(h.um('16:02:16', schuppen('offen'))).toEqual([]);
		expect(h.um('16:02:17', schuppen('offen'))).toEqual([SCHUPPEN]);
		expect(h.w.naechste()).toBeNull();
	});
	it('schweigt sie danach, sagt Hus wenigstens, dass sie aufging', () => {
		const h = haus();
		h.klingel('15:59:40');
		h.um('16:00:17', schuppen('offen'));
		expect(h.um('16:00:30', schuppen(null))).toEqual([]);
		expect(h.um('16:02:17', schuppen(null))).toEqual([SCHUPPEN]);
	});
	it('ohne Klingeln, oder wenn das schon eine Weile her ist, meldet sie sich wie jede andere', () => {
		expect(haus().um('16:00', schuppen('offen'))).toEqual([SCHUPPEN]);
		const h = haus();
		h.klingel('15:55');
		expect(h.um('16:00', schuppen('offen'))).toEqual([SCHUPPEN]);
	});
	it('klingelt der nächste Bote, zählt es wieder', () => {
		const h = haus();
		h.klingel('15:59');
		h.um('16:00', schuppen('offen'));
		h.um('16:00:05', schuppen('zu'));
		h.klingel('16:04');
		h.um('16:04:30', schuppen('offen'));
		expect(h.um('16:04:35', schuppen('zu'))).toEqual(['Paket im Schuppen. Um 16:04 Uhr geklingelt, danach ging der Schuppen kurz auf.']);
	});
	it('andere Türen sind keine Ablage, auch nicht nach dem Klingeln', () => {
		const h = haus();
		h.klingel('15:59:40');
		expect(h.um('16:00', haustuer('offen'))).toEqual([AUF]);
	});
	it('kommt in dem Augenblick jemand heim, sieht er es selbst', () => {
		const h = haus();
		h.klingel('15:59:40');
		h.um('16:00:17', schuppen('offen'));
		expect(h.um('16:00:19', schuppen('offen'), 'jemand')).toEqual([]);
		expect([h.w.naechste(), h.um('16:00:20', schuppen('zu'))]).toEqual([null, []]);
	});
});

describe('Die Einrichtung ändert sich, während ein Bote an der Tür ist', () => {
	const offen = () => {
		const h = haus();
		h.klingel('15:59');
		expect(h.um('16:00', schuppen('offen'))).toEqual([]);
		return h;
	};
	it('ohne Paketort meldet sich die Tür, wie sie es sonst getan hätte', () => {
		const h = offen();
		const { paket: _, paket_tuer: __, ...ohne } = schuppen('offen');
		expect(h.um('16:00:30', ohne)).toEqual(['Tür Schuppen geöffnet. Niemand ist zu Hause.']);
		expect(h.w.naechste()).toBeNull();
	});
	it('ein anderer Paketort gilt sofort', () => {
		const h = offen();
		expect(h.um('16:00:30', { ...schuppen('zu'), paket: 'am Gartenhaus' })[0]).toMatch(/^Paket am Gartenhaus\./);
	});
	it('ist bei Ablauf der Frist die Anwesenheit unklar, wartet Hus nicht auf einen Zeitpunkt in der Vergangenheit', () => {
		const h = offen();
		expect(h.um('16:03', schuppen('offen'), null)).toEqual([]);
		expect(h.w.naechste()).toBeNull();
		expect(h.um('16:04', schuppen('offen'))).toEqual(['Tür Schuppen geöffnet. Niemand ist zu Hause.']);
		expect(h.um('16:05', schuppen('offen'))).toEqual([]);
	});
	it('ist die Tür nicht mehr dabei, wartet nichts ewig auf sie', () => {
		const h = offen();
		h.spaeter('16:03');
		expect(h.w.naechste()).toBeNull();
	});
});

describe('Es klingelt', () => {
	const [DA, WEG] = ['Es hat geklingelt', 'Es hat geklingelt. Niemand ist zu Hause.'];
	it('ist niemand da, kommt es sofort und nur einmal', () => {
		const h = haus();
		expect(h.klingel('13:31')).toEqual([WEG]);
		expect([h.w.naechste(), h.spaeter('13:32')]).toEqual([null, []]);
	});
	it('ist jemand da, sofort für die einen, und nach zwanzig Sekunden für die, die abwarten, ob jemand aufmacht', () => {
		const h = haus();
		expect(h.w.klingel('klingel', 'jemand', um('13:31'))).toEqual([{ art: 'klingel', id: 'klingel', titel: DA, spaet: 'Um 13:31 Uhr.', um: um('13:31'), da: true, wann: 'sofort' }]);
		expect(h.w.naechste()).toBe(um('13:31:20'));
		expect(h.spaeter('13:31:19', 'jemand')).toEqual([]);
		expect(h.w.sehen([], 'jemand', um('13:31:20'))).toMatchObject([{ art: 'klingel', da: true, wann: 'gewartet', um: um('13:31') }]);
		expect([h.w.naechste(), h.spaeter('13:31:21', 'jemand')]).toEqual([null, []]);
	});
	it('macht vorher jemand auf, kommt danach nichts mehr', () => {
		const h = haus();
		h.klingel('13:31', 'jemand');
		expect(h.w.oeffnet(), 'das war die Antwort').toBe(true);
		expect([h.w.naechste(), h.spaeter('13:32', 'jemand')]).toEqual([null, []]);
		expect(h.w.oeffnet(), 'geht die Tür später noch einmal auf, nicht').toBe(false);
	});
	it('wer ungeduldig noch einmal klingelt, meldet sich nicht zweimal, der nächste Besuch schon', () => {
		const h = haus();
		expect(h.klingel('13:31:00')).toEqual([WEG]);
		expect(h.klingel('13:32:30')).toEqual([]);
		expect(h.klingel('13:35')).toEqual([WEG]);
		h.klingel('14:00', 'jemand');
		h.w.oeffnet();
		expect(h.klingel('14:01', 'jemand'), 'kaum ist einer drin, kommt der nächste').toEqual([DA]);
	});
	it('weiß Hus nicht, wer da ist, sagt es nur, dass es geklingelt hat', () => expect(haus().klingel('13:31', null)).toEqual([DA]));
});

describe('Eine Person vor der Kamera', () => {
	const PERSON = 'Person im Garten. Niemand ist zu Hause.';
	it('meldet sich sofort, mit Bild, und je Besuch einmal, egal vor welcher Kamera', () => {
		const h = haus();
		expect(h.person('15:40')).toEqual([true, PERSON]);
		for (const t of ['15:41', '15:50', '15:59']) expect(h.person(t, 'niemand', 'in der Garage'), t).toEqual([false]);
		expect(h.person('16:10')).toEqual([true, PERSON]);
	});
	it('ohne Ort heißt sie nach der Kamera', () => {
		const { anlaesse } = haus().w.person({ id: 'k', lang: 'Kamera Einfahrt' }, 'niemand', '', um('15:40'));
		expect(anlaesse[0].titel).toBe('Person vor der Kamera Einfahrt');
	});
	it('kurz nach dem Klingeln ist es meist der Bote: Legt er ein Paket ab, kommt nur das', () => {
		const h = haus();
		h.klingel('15:59:40');
		expect(h.person('16:00:13')).toEqual([true]);
		h.um('16:00:17', schuppen('offen'));
		expect(h.um('16:00:20', schuppen('zu'))).toHaveLength(1);
		expect(h.person('16:00:25')).toEqual([false]);
		expect([h.w.naechste(), h.spaeter('16:05')]).toEqual([null, []]);
	});
	it('folgt nichts, meldet sie sich nach anderthalb Minuten doch', () => {
		const h = haus();
		h.klingel('15:26:41');
		expect(h.person('15:27:31')).toEqual([true]);
		expect(h.w.naechste()).toBe(um('15:29:01'));
		expect(h.spaeter('15:29:00')).toEqual([]);
		expect(h.w.sehen([], 'niemand', um('15:29:01'))).toMatchObject([{ art: 'person', id: 'camera.garten', titel: 'Person im Garten', um: um('15:27:31') }]);
		expect(h.spaeter('15:29:02')).toEqual([]);
	});
	it('ging eben eine Tür auf, hat sich die schon gemeldet. Geht sie danach auf, kommt beides', () => {
		const h = haus();
		h.um('14:32', haustuer('offen'));
		expect(h.person('14:33')).toEqual([false]);
		const g = haus();
		expect(g.person('14:40:28')).toEqual([true, PERSON]);
		expect(g.um('14:40:41', haustuer('offen'))).toEqual([AUF]);
	});
	it('ist jemand da, nur nachts, und dann mit dem Stand der Türen', () => {
		expect(haus().person('15:40', 'jemand')).toEqual([false]);
		expect(haus().person('20:59', 'jemand')).toEqual([false]);
		for (const t of ['21:00', '23:05']) expect(haus().person(t, 'jemand'), t).toEqual([true, 'Person im Garten. Alle Türen sind zu.']);
		expect(new Wache().person({ id: 'k', lang: 'Kamera' }, 'jemand', 'x', um('05:59')).anlaesse[0]).toMatchObject({ da: true, spaet: 'Um 05:59 Uhr.' });
		expect(new Wache().person({ id: 'k', lang: 'Kamera' }, 'jemand', 'x', um('06:00')).anlaesse).toEqual([]);
	});
	it('nachts nicht, wenn eben jemand aus dem Haus ging, auch durchs Garagentor', () => {
		for (const o of [haustuer, tor]) {
			const h = haus();
			h.um('23:05:25', o('offen'), 'jemand');
			expect(h.person('23:05:37', 'jemand')).toEqual([false]);
			expect(h.person('23:20', 'jemand'), 'die Tür ist lange zu, gesehen wurde er auch schon länger nicht').toEqual([true, 'Person im Garten. Alle Türen sind zu.']);
		}
	});
	it('weiß Hus nicht, wer da ist, meldet es nichts', () => expect(haus().person('15:40', null)).toEqual([false]));
	it('kommt jemand heim, während Hus noch auf den Boten wartet, sieht er es selbst', () => {
		const h = haus();
		h.klingel('15:26:41');
		h.person('15:27:31');
		expect(h.spaeter('15:28', 'jemand')).toEqual([]);
		expect([h.w.naechste(), h.spaeter('15:30')]).toEqual([null, []]);
	});
});

describe('Wer es will', () => {
	const alle: [string, Pick<Anlass, 'art' | 'da' | 'wann'>][] = [['Tür', { art: 'tueren' }], ['Paket', { art: 'paket' }], ['Klingel weg', { art: 'klingel' }], ['Klingel sofort', { art: 'klingel', da: true, wann: 'sofort' }], ['Klingel gewartet', { art: 'klingel', da: true, wann: 'gewartet' }], ['Person weg', { art: 'person' }], ['Person nachts', { art: 'person', da: true }]];
	const bekommt = (...aus: string[]) => alle.filter(([, a]) => will(new Set(aus), a)).map(([n]) => n);
	it('von selbst alles, die Klingel sofort', () => expect(bekommt()).toEqual(['Tür', 'Paket', 'Klingel weg', 'Klingel sofort', 'Person weg', 'Person nachts']));
	it.each([
		[['klingel'], ['Tür', 'Paket', 'Person weg', 'Person nachts']],
		[['klingel_da'], ['Tür', 'Paket', 'Klingel weg', 'Person weg', 'Person nachts']],
		[['klingel_sofort'], ['Tür', 'Paket', 'Klingel weg', 'Klingel gewartet', 'Person weg', 'Person nachts']],
		[['person'], ['Tür', 'Paket', 'Klingel weg', 'Klingel sofort']],
		[['person_nachts'], ['Tür', 'Paket', 'Klingel weg', 'Klingel sofort', 'Person weg']],
		[['tueren', 'paket'], ['Klingel weg', 'Klingel sofort', 'Person weg', 'Person nachts']]
	])('ohne %j', (aus, kommt) => expect(bekommt(...aus)).toEqual(kommt));
	it('in einem Wort', () => expect([[], ['klingel_sofort'], ['klingel_da'], ['klingel_da', 'klingel_sofort']].map((l) => klingel_da(new Set(l)))).toEqual(['sofort', 'warten', 'nie', 'nie']));
});
