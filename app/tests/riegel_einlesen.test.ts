/**
 * Geht die Tür auf, während Hus alles neu einliest, bleibt der Riegel drin. Home Assistant beantwortet zuerst die Frage nach allen
 * Zuständen und meldet gleich danach „offen“. Staut es sich im Netz, kommt beides in einem Paket an, und dann ist die Meldung schon
 * verarbeitet, ehe die ältere Antwort gilt.
 */
import net from 'node:net';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { db } from '#lib/server/db';
import { zugang } from '#lib/server/db/schema';
import { einrichtung_laden } from '#lib/server/einrichtung';
import { abgelesen, haus, haus_beenden, neu_einlesen, verbinden } from '#lib/server/haus';
import { bis, leeren, person, rufen } from './hilfe';

const [SCHLOSS, KONTAKT] = ['lock.garagentuer', 'binary_sensor.garagentuer'];
let s: Spielhaus;
let key: string;
/** Ein Netz, in dem es sich staut: Was von Home Assistant kommt, wartet so viele Millisekunden und kommt dann auf einmal. */
let stau = 0;
const netz = net.createServer((hus) => {
	const ha = net.connect(Number(new URL(s.url).port), '127.0.0.1');
	let da: Buffer[] = [];
	hus.on('data', (x) => ha.write(x));
	ha.on('data', (x) => {
		if (!stau && !da.length) return void hus.write(x);
		if (da.push(Buffer.from(x as Buffer)) === 1) setTimeout(() => (hus.write(Buffer.concat(da)), (da = [])), stau);
	});
	for (const [a, b] of [[hus, ha], [ha, hus]]) a.on('error', () => b.destroy()).on('close', () => b.destroy());
});
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	await leeren();
	s = await spielhaus({ tempo: 0.02, zeit: 'abend' });
	await new Promise<void>((ok) => netz.listen(0, '127.0.0.1', ok));
	await db.insert(zugang).values({ dienst: 'home_assistant', url: `http://127.0.0.1:${(netz.address() as net.AddressInfo).port}`, schluessel: TOKEN });
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	await einrichtung_laden(JSON.stringify({ geraete: { [SCHLOSS]: { angaben: { tuer: KONTAKT } } } }));
	key = (await schluessel_anlegen({ name: 'Skript', bereich: 'haushalt', von: (await person('Anna')).id })).klartext;
});
afterAll(async () => {
	haus_beenden();
	netz.close();
	await s.schliessen();
	vi.restoreAllMocks();
});

it('Geht die Tür auf, während Hus alles neu einliest, gilt die Meldung und nicht die ältere Antwort', async () => {
	s.setzen(KONTAKT, 'off');
	s.setzen(SCHLOSS, 'unlocked');
	await bis(() => haus().geraete[SCHLOSS].kontakt?.stand === 'zu' && haus().geraete[SCHLOSS].zu === false);
	s.aufrufe.length = 0;
	// Die Antwort geht hinaus, und unmittelbar danach die Meldung.
	s.stoerung.bei = { frage: 'get_states', tun: () => queueMicrotask(() => s.setzen(KONTAKT, 'on')) };
	stau = 30;
	let fertig = false;
	const lesen = neu_einlesen().finally(() => (fertig = true));
	const glaubt = new Set<string>();
	const fehler = new Set<string>();
	// Von der Meldung an, bis alles eingelesen ist.
	while (!fertig) {
		if (haus().geraete[KONTAKT].stand === 'offen') {
			glaubt.add(String(abgelesen(SCHLOSS)?.kontakt?.stand));
			fehler.add(String((await rufen('POST', '/api/v1/schalten', { kopf: { authorization: `Bearer ${key}` }, herkunft: null, body: { id: SCHLOSS, was: 'ab' } })).daten.fehler));
		}
		// Lehnt Hus gleich ab, käme sonst das Netz nie zum Zug.
		await new Promise((f) => setTimeout(f, 1));
	}
	await lesen;
	stau = 0;
	expect([[...glaubt], [...fehler], s.aufrufe]).toEqual([['offen'], ['Garagentür steht noch offen.'], []]);
});
