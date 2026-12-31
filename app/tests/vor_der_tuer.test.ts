/**
 * Hus steht unter einer anderen Adresse offen als der aus ORIGIN: Dann lehnt es alles ab, was etwas ändert, und wer davorsitzt, erfährt,
 * woran es liegt. Vor der Anmeldung sagt es die Seite (AdressHinweis.svelte), danach die Antwort (ingress.ts › anfrage_ablehnen). Aus Pleje.
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const umgebung = vi.hoisted(() => ({ slug: undefined as string | undefined }));
vi.mock('./umgebung', async (echt) => Object.defineProperty({ ...((await echt()) as object) }, 'HA_APP_SLUG', { get: () => umgebung.slug, enumerable: true }));

import { adresse_eintragen } from '#lib/ha_app';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import { anfrage_ablehnen, direkte_origin_setzen, ingress_konfig_setzen } from '#lib/server/ingress';
import { nur_hier } from '#lib/zugang';
import { leeren, person, rufen } from './hilfe';

const BASIS = '/api/hassio_ingress/abc123';
const SUPERVISOR = '172.30.32.2';
const IN_HA = { von: SUPERVISOR, kopf: { 'x-ingress-path': BASIS, 'x-remote-user-id': 'anna', 'x-remote-user-name': 'anna' } };
const quelle = (datei: string) => readFileSync(`src/${datei}`, 'utf8');

let gesagt: string[];
beforeEach(async () => {
	await leeren();
	konfig_setzen(konfig_bilden({}));
	gesagt = [];
	vi.spyOn(console, 'log').mockImplementation(() => {});
	vi.spyOn(console, 'warn').mockImplementation((...t) => void gesagt.push(t.join(' ')));
});
afterEach(() => {
	umgebung.slug = undefined;
	konfig_setzen(undefined);
	ingress_konfig_setzen(undefined);
	direkte_origin_setzen(undefined);
	vi.restoreAllMocks();
});

describe('Vor der Anmeldung', () => {
	const vorlage = quelle('app.html');
	/** Was die Seite dem Browser über die Adresse sagt. */
	const auf_der_seite = async (o: Parameters<typeof rufen>[2] = {}) => {
		const html = await (await rufen('GET', '/anmelden/fehler', { ...o, html: vorlage })).antwort.text();
		expect(html).not.toContain('%hus.');
		return [/ data-adresse="([^"]*)"/.exec(html)?.[1], / data-ha-app="([^"]*)"/.exec(html)?.[1]];
	};

	it('nennt jede Seite die Adresse, die Hus kennt', async () => expect(await auf_der_seite()).toEqual(['https://hus.test', '']));
	it('steht der Hinweis auf jeder Seite davor und dort, wo ein abgelehntes Formular landet', () => {
		expect(quelle('lib/components/Anmeldeseite.svelte')).toContain('<AdressHinweis />');
		for (const seite of ['einrichten', 'anmelden', 'anmelden/fehler', 'einladung/[token]', 'passwort/[token]']) expect(quelle(`routes/${seite}/+page.svelte`), seite).toContain('<Anmeldeseite');
		expect(quelle('routes/+error.svelte')).toContain('{#if abgelehnt}<AdressHinweis />{/if}');
	});
	it('bricht, was in der Kopfzeile Host steht, nicht aus dem Attribut aus', async () => {
		const html = await (await rufen('GET', '/anmelden/fehler', { basis: 'http://a"b$&c', html: vorlage })).antwort.text();
		expect(html).toContain('<html lang="de" data-adresse="http://a%22b$%26c" data-ha-app="" data-stand="">');
	});
	it('gilt in der Seitenleiste die von Home Assistant, am offenen Port daneben die eigene', async () => {
		ingress_konfig_setzen({ anmeldung: 'alle' });
		umgebung.slug = '58ade7f9_hus';
		expect((await auf_der_seite(IN_HA))[0]).toBe('');
		expect((await auf_der_seite())[0]).toBe('https://hus.test');
	});
	it('sagt die App in Home Assistant dazu, ob dort schon eine eingetragen ist, und wo man sie einträgt', async () => {
		umgebung.slug = '58ade7f9_hus';
		direkte_origin_setzen(null);
		expect((await auf_der_seite())[1]).toBe('leer');
		direkte_origin_setzen('https://hus.example.net');
		expect((await auf_der_seite())[1]).toBe('eingestellt');
		expect(adresse_eintragen('http://192.168.1.20:3200', null)).toBe(
			'Unter http://192.168.1.20:3200 klappt das Anmelden noch nicht. Trag diese Adresse in Home Assistant in den Einstellungen der App Hus unter „Öffentliche Adresse“ (origin) ein und starte die App neu. Das Feld erscheint dort erst mit „Nicht verwendete optionale Konfigurationsoptionen einblenden“.'
		);
		expect(adresse_eintragen('https://neu.example.net', 'https://hus.example.net')).toMatch(/^Hus ist auf https:\/\/hus\.example\.net eingestellt, .* Trag https:\/\/neu\.example\.net in Home Assistant/);
	});
	it('schickt niemanden von https auf http: Dann führt der Verweis dorthin, statt die .env zu ändern', () => {
		expect(quelle('lib/components/AdressHinweis.svelte')).toMatch(/falsch\.ha_app !== 'leer' && dort_oeffnen\(falsch\.erwartet, falsch\.hier\)[^]*Öffne stattdessen <a href=\{falsch\.erwartet\}>/);
	});
});

describe('Abgelehnt', () => {
	const antwort = (kopf: Record<string, string> = {}, weg = '/schalten', basis = '') =>
		anfrage_ablehnen(new Request('http://nas.local:3200/', { method: 'POST', headers: { origin: 'http://nas.local:3200', ...kopf } }), weg, basis);
	/** Was die Seite daraus liest: `anfragen()` das Feld `fehler`, SvelteKit das verpackte Ergebnis einer Aktion. */
	const satz = async (r: Response) => {
		const d = await r.json();
		return d.type === 'failure' ? [d.status, JSON.parse(d.data)[JSON.parse(d.data)[0].fehler], d.fehler === JSON.parse(d.data)[1]] : d;
	};
	const OEFFNEN = 'Unter dieser Adresse nimmt Hus nichts an. Öffne https://hus.example.net.';

	it('steht da, unter welcher Adresse es weitergeht: Nach einem Umzug ist man unter der alten noch angemeldet', async () => {
		direkte_origin_setzen('https://hus.example.net');
		expect(await satz(antwort())).toEqual([403, OEFFNEN, true]);
		// Bevor das Skript da ist, schickt der Browser selbst.
		const roh = antwort({ accept: 'text/html,application/xhtml+xml' });
		expect([roh.status, roh.headers.get('content-type'), await roh.text()]).toEqual([403, 'text/plain; charset=utf-8', OEFFNEN]);
		// Vor der Anmeldung steht auf der Seite schon, was fehlt.
		for (const weg of ['/einrichten', '/anmelden', '/einladung/[token]', '/passwort/[token]']) expect(await satz(antwort({}, weg)), weg).toEqual([403, 'Unter dieser Adresse nimmt Hus nichts an.', true]);
	});
	it('gilt das für jede schreibende Anfrage, auch mit gültiger Sitzung, und schaltet nichts', async () => {
		direkte_origin_setzen('https://hus.test');
		const cookies = { hus_sitzung: (await sitzung_anlegen((await person('Anna')).id)).id };
		const von = { cookies, herkunft: 'http://192.168.1.20:3200' };
		const schalten = await rufen('POST', '/schalten', { ...von, body: { id: 'haus', was: 'licht_aus' } });
		expect([schalten.status, schalten.daten.fehler]).toEqual([403, 'Unter dieser Adresse nimmt Hus nichts an. Öffne https://hus.test.']);
		expect(schalten.kopf.get('x-frame-options')).toBe('SAMEORIGIN');
		const konto = await rufen('POST', '/einrichten', { aktion: 'default', felder: { anzeigename: 'Anna', benutzername: 'anna', passwort: 'ein langes Passwort' }, herkunft: 'http://192.168.1.20:3200' });
		expect([konto.status, konto.daten.type, konto.daten.fehler]).toEqual([403, 'failure', 'Unter dieser Adresse nimmt Hus nichts an.']);
	});
	it('nennt es keine Adresse, wenn es daran nicht liegt', async () => {
		direkte_origin_setzen('https://hus.example.net');
		const fremd = { fehler: 'Diese Anfrage kommt von einer fremden Seite.' };
		const anders: Record<string, string>[] = [{ origin: 'null' }, { origin: 'https://boese.example', 'sec-fetch-site': 'cross-site' }, { origin: 'https://hus.example.net' }];
		for (const kopf of anders) expect(await satz(antwort(kopf)), JSON.stringify(kopf)).toEqual(fremd);
		// In der Seitenleiste gehört die Adresse zu Home Assistant.
		expect(await satz(antwort({}, '/schalten', BASIS))).toEqual(fremd);
	});
	it('führt es niemanden ins Leere: ohne eigene Adresse oder mit localhost aus der Vorlage gehört diese hier eingetragen', async () => {
		for (const eigene of [null, 'http://localhost:3200']) {
			direkte_origin_setzen(eigene);
			expect(await satz(antwort())).toEqual([403, 'Unter dieser Adresse nimmt Hus nichts an. Trag sie auf dem Server als ORIGIN ein.', true]);
		}
		// Am Server selbst führt localhost ans Ziel.
		expect((await satz(antwort({ origin: 'http://127.0.0.1:3200' })))[1]).toBe('Unter dieser Adresse nimmt Hus nichts an. Öffne http://localhost:3200.');
		umgebung.slug = '58ade7f9_hus';
		expect((await satz(antwort()))[1]).toBe('Unter dieser Adresse nimmt Hus nichts an. Trag sie in Home Assistant in den Einstellungen der App Hus unter „Öffentliche Adresse“ (origin) ein und starte die App neu.');
	});
	it('steht es je Adresse einmal im Log, und wer sich welche ausdenkt, schreibt es nicht voll', () => {
		direkte_origin_setzen('http://localhost:3200');
		for (let i = 0; i < 3; i++) antwort({ origin: 'http://einmal.example:3200' });
		expect(gesagt).toEqual(['Hus: Anfrage von http://einmal.example:3200 abgelehnt. Eingestellt ist http://localhost:3200 (ORIGIN).']);
		antwort({ origin: 'http://proxy.example', 'x-forwarded-host': 'homeassistant:8123' }, '/schalten', BASIS);
		expect(gesagt[1]).toBe('Hus: Anfrage von http://proxy.example abgelehnt. Home Assistant nennt homeassistant:8123.');
		for (let i = 0; i < 100; i++) antwort({ origin: `http://ausgedacht${i}.example` });
		expect(gesagt.length).toBeLessThanOrEqual(20);
	});
});

describe('Ohne Anmeldung', () => {
	it.each(['/anmelden', '/einrichten', '/passwort/[token]', '/schalten', '/api/v1/schalten'])('nimmt %s nur kurze Anfragen an, auch mit einem erfundenen Cookie oder Schlüssel', async (weg) => {
		const status = async (laenge: number) => (await rufen('POST', weg.replace('[token]', 'x'), { aktion: weg.startsWith('/schalten') || weg.startsWith('/api') ? undefined : 'default', body: { name: 'x'.repeat(laenge) }, felder: weg.startsWith('/schalten') || weg.startsWith('/api') ? undefined : { name: 'x'.repeat(laenge) }, cookies: { hus_sitzung: 'erfunden' }, kopf: { authorization: `Bearer hus_${'x'.repeat(32)}` } })).status;
		expect(await status(200)).not.toBe(413);
		expect(await status(200_000)).toBe(413);
	});
	it('wer angemeldet ist, lädt auch eine große Einrichtung, und ein Programm mit Schlüssel genauso', async () => {
		const anna = await person('Anna');
		const cookies = { hus_sitzung: (await sitzung_anlegen(anna.id)).id };
		expect((await rufen('POST', '/schalten', { cookies, body: { name: 'x'.repeat(200_000) } })).status).not.toBe(413);
		const { klartext } = await schluessel_anlegen({ name: 'Skript', bereich: 'haushalt', von: anna.id });
		expect((await rufen('POST', '/api/v1/schalten', { kopf: { authorization: `Bearer ${klartext}` }, body: { name: 'x'.repeat(200_000) } })).status).not.toBe(413);
		ingress_konfig_setzen({ anmeldung: 'alle' });
		expect((await rufen('POST', '/schalten', { ...IN_HA, kopf: { ...IN_HA.kopf, 'x-forwarded-host': 'hus.test', 'x-forwarded-proto': 'https' }, body: { name: 'x'.repeat(200_000) } })).status).not.toBe(413);
	});
});

it.each([
	['http://localhost:3200', true],
	['http://127.0.0.1:3200/einladung/x', true],
	['http://[::1]:3200', true],
	['http://192.168.1.20:3200', false],
	['https://localhost.example.net', false],
	['https://hus.example.net/localhost', false]
])('%s führt nur auf dem Rechner selbst ans Ziel: %s', (adresse, ja) => expect(nur_hier(adresse)).toBe(ja));
