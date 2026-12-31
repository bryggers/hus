/** „Demnächst“ aus den Kalendern: Ein Termin zählt, bis er vorbei ist. Nur der Müll steht ab mittags wieder drin. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { db } from '#lib/server/db';
import { geraet, zugang } from '#lib/server/db/schema';
import { haus, haus_beenden, kalender_holen, kalender_nachsehen, verbinden } from '#lib/server/haus';
import { ereignisstrom } from '#lib/server/live';
import { STANDARDZONE, zone_setzen } from '#lib/zeit';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, mithoeren } from './hilfe';

const [FAMILIE, MUELL] = ['calendar.familie', 'calendar.muell'];
let s: Spielhaus;
const da = (id = FAMILIE) => { const g = haus().geraete[id]; return g.tag ? `${g.tag} ${g.text}` : null; };
/** Uhrzeit für Uhrzeit, ohne neu zu fragen. */
const der_reihe_nach = (l: [zeit: string, steht: string | null][], id = FAMILIE) => {
	for (const [zeit, steht] of l) {
		vi.setSystemTime(new Date(zeit));
		kalender_nachsehen();
		expect(da(id), zeit).toBe(steht);
	}
};
gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	await leeren();
	s = await spielhaus();
	s.dazu(FAMILIE, 'off', { friendly_name: 'Familie' }, null);
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	await db.insert(geraet).values([{ id: FAMILIE, sichtbar: true }, { id: MUELL, sichtbar: true, symbol: 'muell' }]);
	await verbinden();
	await bis(() => haus().leitung === 'ja' && !!da(MUELL));
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	vi.restoreAllMocks();
});
beforeEach(() => void vi.setSystemTime(new Date('2027-05-12T09:00:00+02:00')));
afterEach(() => zone_setzen(STANDARDZONE));

describe('Ein Termin zählt bis zu seinem Ende', () => {
	it('der am Abend steht auch nach zwölf noch da, und danach der nächste', async () => {
		s.termine[FAMILIE] = [{ start: '2027-05-12T18:00:00+02:00', end: '2027-05-12T19:30:00+02:00', summary: 'Elternabend' }, { start: '2027-05-14T10:00:00+02:00', end: '2027-05-14T11:00:00+02:00', summary: 'Zahnarzt' }];
		await kalender_holen();
		der_reihe_nach([
			['2027-05-12T09:00:00+02:00', '2027-05-12 Elternabend'],
			['2027-05-12T15:00:00+02:00', '2027-05-12 Elternabend'],
			['2027-05-12T19:29:00+02:00', '2027-05-12 Elternabend'],
			['2027-05-12T19:30:00+02:00', '2027-05-14 Zahnarzt'],
			['2027-05-14T11:01:00+02:00', null]
		]);
	});
	it('einer für den ganzen Tag bis Mitternacht', async () => {
		// Home Assistant nennt als Ende den Tag danach.
		s.termine[FAMILIE] = [{ start: '2027-05-12', end: '2027-05-13', summary: 'Geburtstag' }];
		await kalender_holen();
		der_reihe_nach([['2027-05-12T23:59:00+02:00', '2027-05-12 Geburtstag'], ['2027-05-13T00:00:00+02:00', null]]);
	});
	it('was schon länger läuft, verdeckt nicht, was kommt. Kommt nichts, steht es da', async () => {
		s.termine[FAMILIE] = [{ start: '2027-05-10', end: '2027-05-22', summary: 'Ferien' }, { start: '2027-05-15', end: '2027-05-16', summary: 'Flohmarkt' }];
		await kalender_holen();
		der_reihe_nach([['2027-05-12T09:00:00+02:00', '2027-05-15 Flohmarkt'], ['2027-05-16T09:00:00+02:00', '2027-05-16 Ferien'], ['2027-05-21T22:00:00+02:00', '2027-05-21 Ferien'], ['2027-05-22T00:00:00+02:00', null]]);
	});
	it('abends steht dabei, was morgen ist, auch wenn heute noch etwas läuft', async () => {
		s.termine[FAMILIE] = [{ start: '2027-05-12', end: '2027-05-13', summary: 'Geburtstag' }, { start: '2027-05-12T20:00:00+02:00', end: '2027-05-12T23:00:00+02:00', summary: 'Kino' }, { start: '2027-05-13T09:00:00+02:00', end: '2027-05-13T10:00:00+02:00', summary: 'Zahnarzt' }, { start: '2027-05-13T17:00:00+02:00', end: '2027-05-13T18:00:00+02:00', summary: 'Turnen' }];
		await kalender_holen();
		der_reihe_nach([['2027-05-12T22:30:00+02:00', '2027-05-12 Geburtstag und Kino']]);
		expect(haus().geraete[FAMILIE].danach).toEqual({ tag: '2027-05-13', text: 'Zahnarzt und Turnen' });
		// Nach Mitternacht ist es der nächste, und danach kommt nichts mehr.
		der_reihe_nach([['2027-05-13T00:00:00+02:00', '2027-05-13 Zahnarzt und Turnen']]);
		expect(haus().geraete[FAMILIE]).not.toHaveProperty('danach');
		// Liegt der nächste ohnehin erst später, genügt er.
		der_reihe_nach([['2027-05-11T12:00:00+02:00', '2027-05-12 Geburtstag und Kino']]);
		expect(haus().geraete[FAMILIE]).not.toHaveProperty('danach');
	});
	it('nennt jemand kein Ende, gilt ein Tag für den ganzen Tag und eine Uhrzeit bis dahin', async () => {
		s.termine[FAMILIE] = [{ start: '2027-05-12T18:00:00+02:00', summary: 'Anruf' }, { start: '2027-05-13', summary: 'Markt' }];
		await kalender_holen();
		der_reihe_nach([['2027-05-12T17:59:00+02:00', '2027-05-12 Anruf'], ['2027-05-12T18:00:00+02:00', '2027-05-13 Markt'], ['2027-05-13T20:00:00+02:00', '2027-05-13 Markt']]);
	});
});

it('Der Müll von heute zählt nur bis mittags: Danach steht die Tonne wieder drin', async () => {
	s.termine[MUELL] = [{ start: '2027-05-12', end: '2027-05-13', summary: 'Papier' }, { start: '2027-05-19', end: '2027-05-20', summary: 'Bio' }];
	await kalender_holen();
	der_reihe_nach([['2027-05-12T11:59:00+02:00', '2027-05-12 Papier'], ['2027-05-12T12:00:00+02:00', '2027-05-19 Bio']], MUELL);
});

it('Offene Seiten erfahren es, sobald einer vorbei ist, und sonst nichts', async () => {
	s.termine[FAMILIE] = [{ start: '2027-05-12T10:00:00+02:00', end: '2027-05-12T11:00:00+02:00', summary: 'Arzt' }];
	await kalender_holen();
	const strom = mithoeren(ereignisstrom(new AbortController().signal, { sitzung: null, person: 'x' }, async () => true, haus));
	der_reihe_nach([['2027-05-12T10:30:00+02:00', '2027-05-12 Arzt'], ['2027-05-12T10:31:00+02:00', '2027-05-12 Arzt'], ['2027-05-12T11:00:00+02:00', null]]);
	const gehoert = () => strom.von('aenderung').map((a) => a.geraete.map((x: { id: string; tag: string | null }) => [x.id, x.tag]));
	await bis(() => gehoert().at(-1)?.[0]?.[1] === null);
	// Hus sammelt kurz: Dass der Termin gerade dazukam, erfährt die Seite deshalb manchmal noch für sich, mit derselben Änderung sonst.
	const [davor, danach] = [gehoert().slice(0, -1), gehoert().at(-1)];
	expect(danach).toEqual([[FAMILIE, null]]);
	expect([[], [[[FAMILIE, '2027-05-12 Arzt']]]]).toContainEqual(davor);
	await strom.schliessen();
});

it('Gefragt wird ab heute null Uhr vor Ort. In UTC ist dort abends schon morgen, und der Abend fehlte', async () => {
	zone_setzen('America/Chicago');
	vi.setSystemTime(new Date('2027-05-12T20:00:00-05:00'));
	s.aufrufe.length = 0;
	await kalender_holen();
	const ab = s.aufrufe.find((a) => a.domain === 'calendar')!.daten.start_date_time as string;
	expect(new Date(ab).getTime()).toBe(Date.parse('2027-05-12T00:00:00-05:00'));
});
