/**
 * Womit man Schloss und Tor öffnet, heißt in Hus wie auf dem Gerät davor: Face ID, Touch ID, Fingerabdruck, Windows Hello
 * oder Passkey. Jeder Satz muss mit jedem der fünf Wörter stimmen, und keiner darf das Wort eines anderen Geräts nennen.
 *
 *   SAETZE=an npx vitest run tests/passkey_wort.test.ts --reporter=default        zeigt sie alle, zum Lesen
 */
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { passkey_geht, passkey_wort } from '#lib/geraet';
import type { EinstellungenDaten } from '#lib/einstellungen';
import type { Geraet, Haus } from '#lib/haus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { sitzung_anlegen } from '#lib/server/auth';
import type { Benutzer } from '#lib/server/db/schema';
import { load as ganz_oben } from '../src/routes/+layout.server';
import { im_browser } from './browser';
import { g, h, leeren, person, r, rufen } from './hilfe';

/** Je Wort ein paar Geräte, wie sie sich im User-Agent nennen. */
const GERAETE: Record<string, (string | null)[]> = {
	'Face ID': [
		'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1',
		'Mozilla/5.0 (iPad; CPU OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.7499.38 Mobile/15E148 Safari/604.1'
	],
	'Touch ID': ['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15'],
	Fingerabdruck: ['Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36', 'Mozilla/5.0 (Android 16; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0'],
	'Windows Hello': ['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0'],
	Passkey: ['Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36', 'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36', 'HomeAssistant/2026.12.4 aiohttp/3.13.2 Python/3.14', 'curl/8.17.0', '', null]
};
const WORTE = Object.keys(GERAETE);
const lesbar = (s: string) => s.replace(/&nbsp;|\\u00a0|\u00a0/g, ' ');

it.each(Object.entries(GERAETE).flatMap(([wort, l]) => l.map((ua) => [wort, ua] as const)))('%s: %s', (wort, ua) => {
	expect(passkey_wort(ua)).toBe(wort);
});

it('ein Passkey entsteht nur über https und nur unter einem Namen, oder auf dem Rechner selbst', () => {
	for (const ja of ['https://hus.example.net', 'https://haus.tail1234.ts.net', 'http://localhost:3200', 'http://hus.localhost:3200']) expect(passkey_geht(ja), ja).toBe(true);
	for (const nein of ['http://hus.example.net', 'http://192.0.2.7:3200', 'https://192.0.2.7', 'https://[2001:db8::7]', 'http://127.0.0.1:3200', 'http://nichtlocalhost', '', undefined]) expect(passkey_geht(nein), String(nein)).toBe(false);
});

/** Ohne Kommentare: Dort heißt die Sache weiter Face ID. */
const quellen = Object.entries(import.meta.glob<string>('../src/**/*.{svelte,ts}', { query: '?raw', import: 'default', eager: true })).map(([datei, text]) => ({
	datei: datei.replace('../src/', ''),
	text: lesbar(text.replace(/<!--[^]*?-->|\/\*[^]*?\*\/|(?<![:\\])\/\/.*$/gm, ''))
}));

describe('Im Quelltext', () => {
	it('steht nirgends das Wort eines bestimmten Geräts, sonst liest es auch, wer ein anderes hat', () => {
		// „mit Passkey“ sagt nur der Server. Woanders setzt niemand das Wort dafür ein.
		const fremd = (datei: string) => new RegExp(`.{0,60}(?:Face ID|Touch ID|Fingerabdruck|Windows Hello${/server/.test(datei) ? '' : '|mit Passkey'}).{0,40}`, 'g');
		const gefunden = quellen.flatMap(({ datei, text }) => (datei === 'lib/geraet.ts' ? [] : [...text.matchAll(fremd(datei))].map((m) => `${datei}: ${m[0].trim()}`)));
		expect(gefunden, 'Auf der Seite gehört `passkey_wort` aus page.data hin, auf dem Server „mit Passkey“ (docs/oberflaeche.md, „Wörter“)').toEqual([]);
	});

	/** Jede Stelle, mit dem Stück Satz davor und dahinter, das feststeht. Auf dem Server ist es „mit Passkey“ (lib/server/fehler.ts). */
	const stellen = quellen
		.filter(({ datei }) => datei !== 'lib/server/fehler.ts')
		.flatMap(({ datei, text }) => [...text.matchAll(/([^`'"<>{}$\n]*)(?:\$?\{(?:(?:page\.)?data\.)?passkey_wort\}|(?<=\bmit )Passkey\b)([^`'"<>{}$\n]*)/g)].map(([, davor, danach]) => ({ datei, davor: davor.trimStart(), danach: danach.trimEnd() })));
	if (process.env.SAETZE) for (const s of stellen) console.log(`${s.datei}\n${WORTE.map((w) => `    ${s.davor}${w}${s.danach}`).join('\n')}`);

	it('steht es nur dort, wo alle fünf passen: hinter „mit“ und „kein“, oder für sich', () => {
		expect(stellen.length).toBeGreaterThan(20);
		const holprig = stellen.filter(({ davor, danach }) => {
			// Was dahinter kommt, darf es nicht wieder aufgreifen: Es heißt „der Fingerabdruck“, aber „Face ID“ richtet niemand als „ihn“ ein.
			if (/\b(?:mit|kein) $/i.test(davor)) return /^[.,].*\b(?:er|es|ihn|ihm|sie)\b/.test(danach);
			// „Der Fingerabdruck“, aber „Face ID“: Mitten im Satz bräuchte das eine einen Artikel, das andere nicht.
			const fuer_sich = /(?:^|, | und )$/.test(davor);
			return !fuer_sich || !/^(?:$|, | (?:einrichten|zurücksetzen|eingerichtet\.|entfernt\.|für Schloss und Tor)$)/.test(danach);
		});
		expect(holprig).toEqual([]);
	});
});

it('was jeder neue Haushalt vor der Anleitung liest, sagt neben „Face ID“, dass ein Passkey gemeint ist', () => {
	const lesen = (datei: string) => readFileSync(new URL(`../../${datei}`, import.meta.url), 'utf8');
	const absaetze = ['README.md', 'docs/aenderungsverlauf.md', 'docker/docker-compose.yml', 'docker/beispiele/tailscale/LIESMICH.md', '.github/ISSUE_TEMPLATE/fehler.yml'].flatMap((datei) =>
		lesen(datei)
			.split(/\n(?:\s*#?\s*\n|(?=\s*- ))/)
			.map((text) => ({ datei, text }))
	);
	// Bei den Marken geht es um den Namen selbst.
	expect(absaetze.filter(({ text }) => text.includes('Face ID') && !/Passkey|Marken der Apple/.test(text))).toEqual([]);
});

describe('Vom Server', () => {
	let anna: Benutzer;
	let cookies: Record<string, string>;
	beforeEach(async () => {
		for (const art of ['log', 'warn'] as const) vi.spyOn(console, art).mockImplementation(() => {});
		konfig_setzen(konfig_bilden({}));
		await leeren();
		anna = await person('Anna');
		cookies = { hus_sitzung: (await sitzung_anlegen(anna.id)).id };
	});
	afterEach(() => {
		konfig_setzen(undefined);
		vi.restoreAllMocks();
	});
	const kopf = (wort: string) => ({ 'user-agent': GERAETE[wort][0]! });

	it.each(WORTE)('steht in jeder Antwort das Wort des Geräts, das gefragt hat: %s', async (wort) => {
		// Ein Weg für Skript und eine Aktion einer Seite.
		expect((await rufen('POST', '/passkey', { cookies, kopf: kopf(wort), body: { was: 'entfernen', id: 'x' } })).daten.fehler).toBe(`Das geht nur mit ${wort}. Bitte erst unter Einstellungen einrichten.`);
		const datei = new File([JSON.stringify({ geraete: { 'light.flur': { angaben: { freigabe: true } } } })], 'hus.json');
		expect((await rufen('POST', '/einstellungen/geraete', { aktion: 'laden', cookies, kopf: kopf(wort), felder: { datei } })).daten.fehler).toContain(`Schlösser und Tore gehen ohnehin nur mit ${wort} auf.`);
	});
	it('was dort sonst über Passkeys steht, bleibt, wie es ist', async () => {
		expect((await rufen('POST', '/einstellungen', { aktion: 'person_passkeys', cookies, kopf: kopf('Face ID'), felder: { id: anna.id } })).daten.fehler).toBe('Die eigenen Passkeys entfernst du unter „Konto“.');
	});
	const seite = (wort: string, benutzer?: Benutzer) => ganz_oben({ locals: { benutzer, ingressPfad: '' }, depends: () => {}, cookies: { get: () => undefined }, request: new Request('https://hus.test', { headers: kopf(wort) }) } as never) as Promise<{ passkey_wort: string }>;
	it('die Seiten bekommen es mit ihren Daten, zwei Geräte zugleich jedes seins', async () => {
		expect((await Promise.all(WORTE.map((w) => seite(w, anna)))).map((d) => lesbar(d.passkey_wort))).toEqual(WORTE);
		// Auf dem Schirm bleibt es in einer Zeile.
		expect((await seite('Windows Hello')).passkey_wort).toBe('Windows\u00a0Hello');
	});
	it('was ein Baustein aus `page.data` liest, gibt ein Rahmen auch heraus: Die Typprüfung lässt dort jeden Namen durch', async () => {
		const da = new Set([...Object.keys(await seite('Passkey', anna)), ...Object.keys((await rufen('GET', '/einstellungen/konto', { cookies, daten: 'rahmen' })).daten)]);
		const gelesen = quellen.flatMap(({ datei, text }) => [...text.matchAll(/\bpage\.data\??\.(\w+)/g)].map(([, name]) => ({ datei, name })));
		expect(gelesen.filter((x) => x.name === 'passkey_wort').length).toBeGreaterThan(5);
		expect(gelesen.filter((x) => !da.has(x.name))).toEqual([]);
	});
});

describe('Auf der Seite', () => {
	const browser = im_browser();
	const text = (html: string) => lesbar(html.replace(/<!--.*?-->|<(style|svg)[^]*?<\/\1>/g, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
	afterEach(() => void vi.unstubAllGlobals());
	/** Ein Baustein oder eine Seite, wie der Server sie schreibt. Steht irgendwo „undefined“, kam das Wort dort nicht an. `mehr`: was sonst noch in `page.data` steht. */
	async function zeichnen(datei: string, wort: string, props: object, haus = h([]), mehr: object = {}) {
		const { render } = await browser.laden<typeof import('svelte/server')>('svelte/server');
		const { page } = await browser.laden<{ page: { data: object; url: URL } }>('$app/state');
		const leitung = await browser.laden<typeof import('#lib/live.svelte')>('/src/lib/live.svelte.ts');
		const { default: Baustein } = await browser.laden<{ default: (z: unknown, p: object) => void }>(`/src/${datei}`);
		page.data = { passkey_wort: wort, benutzer: { rolle: 'alles', anzeigename: 'Anna', benutzername: 'anna' }, ...mehr };
		page.url = new URL('https://hus.test/einstellungen');
		const html = render(((z: unknown, p: object) => (leitung.live_setzen(new leitung.Live(haus, Date.now())), Baustein(z, p))) as never, { props } as never).body;
		page.data = {};
		expect(html, datei).not.toContain('undefined');
		return text(html);
	}
	/** Was die Einstellungen von Hus bekommen. */
	async function einstellungen() {
		await leeren();
		const cookies = { hus_sitzung: (await sitzung_anlegen((await person('Anna')).id)).id };
		return (await rufen('GET', '/einstellungen/konto', { cookies, daten: 'rahmen' })).daten as EinstellungenDaten;
	}

	it.each(WORTE)('Türen, Personen und Rückfrage sagen es: %s', async (wort) => {
		const haus = h([g('cover.garage', 'tor', { raum: 'garage', lang: 'Garagentor', stand: 'zu' }), g('cover.hof', 'tor', { raum: 'garage', lang: 'Hoftor', stand: 'zu', vermutet: 'zu' })], [r('garage', { name: 'Garage' })]);
		const tueren = (face_id: boolean, geht = true) => zeichnen('routes/tueren/+page.svelte', wort, { data: { passkey_wort: wort, benutzer: { rolle: 'alles' }, protokoll: [], face_id, passkey_geht: geht } }, haus);
		expect(await tueren(true)).toContain(`Aufschließen und Öffnen gehen nur mit ${wort}. Hoftor meldet sich nicht zurück, `);
		expect(await tueren(false)).toMatch(new RegExp(`Aufschließen und Öffnen gehen nur mit ${wort}\\b[^]*Einrichten`));
		// Ohne https lässt sich keiner einrichten, dann hilft der Verweis nicht.
		const ohne = await tueren(false, false);
		expect(ohne).toContain(`Aufschließen und Öffnen gehen nur mit ${wort}. Hoftor meldet sich nicht zurück, dort gilt das auch fürs Schließen. Dafür muss Hus über https geöffnet sein.`);
		expect(ohne).not.toContain('Einrichten');

		const blatt = (ich: boolean) => zeichnen('lib/components/PersonBlatt.svelte', wort, { mensch: { id: 'x', name: 'Ben', ich, konto: { id: 'x', rolle: 'alles', art: null, passwort: true, passkeys: 1, programme: [] }, da: null }, fehler: null, sendet: false });
		expect(await blatt(true)).toContain(`Passwort und ${wort}`);
		expect(await blatt(false)).toContain(`${wort} zurücksetzen`);
	});

	it.each(WORTE)('die Übersicht der Einstellungen, ihre Suche, das Konto, die Blätter und die ersten Schritte: %s', async (wort) => {
		const data = await einstellungen();
		const tor = h([g('cover.garage', 'tor', { stand: 'zu' })]);
		expect(await zeichnen('lib/components/EinstellungenListe.svelte', wort, { data }, tor)).toMatch(new RegExp(`Passwort, ${wort}, Abmelden ${wort} für Schloss und Tor Einrichten`));
		const { suche } = await browser.laden<typeof import('#lib/einstellungen_suche.svelte')>('/src/lib/einstellungen_suche.svelte.ts');
		suche.begriff = 'fingerabdruck';
		expect(await zeichnen('lib/components/EinstellungenListe.svelte', wort, { data }, tor), 'So heißt auch der Treffer').toContain(` ${wort} Konto `);
		suche.begriff = '';

		expect(await zeichnen('lib/components/Konto.svelte', wort, { data })).toContain(`${wort} für Schloss und Tor Auf diesem Gerät einrichten Aufschließen und Tor öffnen gehen nur damit.`);

		const szene = { id: 'scene.nacht', art: 'szene', name: 'Nacht', ha_name: 'Nacht', raum: null, sichtbar: true, freigabe: true, darin: { id: 'lock.haustuer', name: 'Haustür' } };
		expect(await zeichnen('lib/components/GeraetBlatt.svelte', wort, { geraet: szene, daten: data })).toMatch(new RegExp(`Nur mit ${wort} [^]*„Haustür“ gehört dazu und geht nur mit ${wort}\\. Deshalb gilt das auch für diese Szene\\.`));
		expect(await zeichnen('lib/components/ErsteSchritte.svelte', wort, { l: [{ art: 'face_id' }] })).toContain(`${wort} einrichten Schloss und Tor öffnen sich nur damit`);
	});

	it.each(WORTE)('geht es hier nicht, sagt das Konto, warum, in Home Assistant und ohne https: %s', async (wort) => {
		const data = { ...(await einstellungen()), passkey_geht: false };
		const konto = async (im_ingress: boolean) => zeichnen('lib/components/Konto.svelte', wort, { data: { ...data, im_ingress } });
		expect(await konto(true)).toContain(`Hier geht kein ${wort}. Öffne Hus dafür direkt über seine eigene https-Adresse.`);
		expect(await konto(false)).toContain(`Hier geht kein ${wort}. Das braucht einen Browser, der Passkeys kann, und eine https-Adresse mit einem Namen.`);
	});

	it.each(WORTE)('„Bist du es?“ nennt den schnelleren Weg nur, wem er offensteht: %s', async (wort) => {
		const { frage } = await browser.laden<typeof import('#lib/bestaetigung.svelte')>('/src/lib/bestaetigung.svelte.ts');
		frage.offen = { nummer: 1, vorgang: 1, anbieter: null, fehler: null, prueft: false, antworten: () => {} };
		const blatt = (mehr: object = {}) => zeichnen('lib/components/Rueckfrage.svelte', wort, {}, h([]), { passkey_geht: true, ...mehr });
		const nur = /Das ändert, wer hineinkommt oder was Hus darf\. $/;
		// Ohne https und in der App von Home Assistant kennt der Browser keine Passkeys.
		expect(await blatt()).toMatch(nur);
		vi.stubGlobal('PublicKeyCredential', class {});
		expect(await blatt()).toContain(`was Hus darf. Mit ${wort} geht die Rückfrage schneller, einrichten kannst du das unter Einstellungen.`);
		// Unter einer IP-Adresse kennt er sie, legt aber keinen an.
		expect(await blatt({ passkey_geht: false })).toMatch(nur);
		// Kinder öffnen nichts und haben deshalb keinen.
		expect(await blatt({ benutzer: { rolle: 'kind', anzeigename: 'Ida', benutzername: 'ida' } })).toMatch(nur);
		frage.offen = null;
	});

	it('auf der Seite Türen genügt einmal, auch wenn auf jeder Etage ein Schloss hängt', async () => {
		const schloesser = (...mehr: Geraet[]) => h([g('lock.haustuer', 'schloss', { raum: 'flur', lang: 'Haustür', zu: true }), g('cover.garage', 'tor', { raum: 'garage', lang: 'Garagentor', stand: 'zu' }), ...mehr], [r('flur', { name: 'Flur' }), r('garage', { name: 'Garage' }), r('hof', { name: 'Hof' })]);
		const saetze = async (haus: Haus) => (await zeichnen('routes/tueren/+page.svelte', 'Face ID', { data: { passkey_wort: 'Face ID', benutzer: { rolle: 'alles' }, protokoll: [], face_id: true, passkey_geht: true } }, haus)).split('Aufschließen und Öffnen gehen nur mit Face ID.').slice(1);
		expect(await saetze(schloesser())).toHaveLength(1);
		// Wo sich ein Tor nicht zurückmeldet, gehört der Satz dazu: „dort gilt das auch fürs Schließen“.
		expect(await saetze(schloesser(g('cover.hof', 'tor', { raum: 'hof', lang: 'Hoftor', stand: 'zu', vermutet: 'zu' })))).toEqual([expect.any(String), expect.stringMatching(/^ Hoftor meldet sich nicht zurück, dort gilt das auch fürs Schließen\./)]);
	});
});
