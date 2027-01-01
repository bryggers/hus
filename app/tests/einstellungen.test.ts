/**
 * Die Einstellungen: Wer sieht welche Seite, wer darf was abschicken, und kommt an, wer eine alte
 * Adresse gespeichert hat? Seiten und Aktionen kommen aus den Dateien selbst. Kommt eine dazu,
 * fällt es hier auf, bis jemand gesagt hat, ob Kinder sie sehen und benutzen dürfen.
 */
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { antrieb_stimmt, antrieb_text, finden, gehoert_dazu, menschen, nach_art, zurueck_nach, type Eintrag } from '#lib/einstellungen';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { ablauf, benutzer, benutzerBild, zugang, type Benutzer } from '#lib/server/db/schema';
import { einladung_anlegen } from '#lib/server/einladung';
import { TAKT } from '#lib/server/ha/leitung';
import { haus, haus_beenden, verbinden } from '#lib/server/haus';
import { zuordnen } from '#lib/personen';
import { load as ganz_oben } from '../src/routes/+layout.server';
import { im_browser } from './browser';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, h, leeren, person, r, rufen } from './hilfe';

/** Was ein Kind sieht: die Übersicht, in der nur sein Konto steht, und das Konto selbst. */
const FUER_ALLE = ['/einstellungen', '/einstellungen/konto'];
/** Und was es abschicken darf: alles nur für sich selbst. */
const FUER_SICH = ['passwort', 'passwort_neu', 'konto_verbinden', 'melden', 'nachtruhe'];

const weg = (datei: string) => datei.replace('../src/routes', '').replace(/\/\+page(\.server)?\.(svelte|ts)$/, '');
const seiten = Object.keys(import.meta.glob('../src/routes/einstellungen/**/+page.svelte')).map(weg);
const mit_aktionen = import.meta.glob<{ actions?: Record<string, unknown> }>('../src/routes/einstellungen/**/+page.server.ts');
/** `[id]` ist ein Raum, den es gibt. */
const adresse = (w: string) => w.replace('[id]', 'kueche');

const browser = im_browser();
const sonst = { ...TAKT };
let s: Spielhaus;
const kekse: Record<string, Record<string, string>> = {};
const leute: Record<string, Benutzer> = {};
const holen = (pfad: string, wer?: string, daten?: 'alle' | 'rahmen' | 'seite') => rufen('GET', pfad, { ...(wer ? { cookies: kekse[wer] } : {}), daten });
/** Räume, Geräte, Namen der anderen, Zugänge: nichts davon darf in den Daten eines Kindes stehen. */
function nichts_vom_haushalt(daten: Record<string, unknown> | null) {
	for (const [name, wert] of Object.entries(daten ?? {})) if (Array.isArray(wert)) expect(wert, name).toEqual([]);
	const alles = JSON.stringify(daten ?? {});
	for (const geheim of ['Anna', 'light.', 'binary_sensor.', 'person.', 'script.', s.url, TOKEN, 'hus_']) expect(alles, geheim).not.toContain(geheim);
}

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	Object.assign(TAKT, { puls: 300 });
	await leeren();
	s = await spielhaus({ tempo: 0.02 });
	const anna = (leute.anna = await person('Anna'));
	const ida = await person('Ida', { rolle: 'kind' });
	kekse.anna = { hus_sitzung: (await sitzung_anlegen(anna.id)).id };
	kekse.ida = { hus_sitzung: (await sitzung_anlegen(ida.id)).id };
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	await db.insert(ablauf).values({ id: 'nacht', name: 'Ins Bett gehen', titel: 'Gute Nacht', symbol: 'mond', entity: 'script.gute_nacht', pruefungen: [] });
	await schluessel_anlegen({ name: 'Home Assistant', bereich: 'haushalt', von: anna.id });
	await einladung_anlegen(anna.id, 'alles');
	await verbinden();
	await bis(() => haus().leitung === 'ja');
});
afterAll(async () => {
	haus_beenden();
	Object.assign(TAKT, sonst);
	await s.schliessen();
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});

describe('Jede Seite', () => {
	it('gibt es, und die Liste hier ist vollständig', () => {
		expect(seiten.sort()).toEqual(['', '/ablaeufe', '/bildschirme', '/bildschirme/verbinden', '/grundriss', '/klingel', '/konto', '/leuchten', '/maschinen', '/personen', '/raeume/[id]', '/regner', '/technik', '/tueren'].map((x) => `/einstellungen${x}`));
	});
	it.each(seiten)('%s: Erwachsene sehen sie, Kinder nur ihr Konto, und ohne Anmeldung geht es dorthin', async (w) => {
		expect((await holen(adresse(w), 'anna')).status).toBe(200);
		const kind = await holen(adresse(w), 'ida');
		if (FUER_ALLE.includes(w)) expect(kind.status).toBe(200);
		else expect([kind.status, kind.kopf.get('location')]).toEqual([303, '/einstellungen']);
		const niemand = await holen(adresse(w));
		expect([niemand.status, niemand.kopf.get('location')]).toEqual([303, expect.stringMatching(/^\/anmelden/)]);
	});
	it.each(FUER_ALLE)('%s: Mit der Seite eines Kindes kommt nichts vom Haushalt mit', async (w) => {
		const { daten } = await holen(w, 'ida');
		expect(daten.ich.rolle).toBe('kind');
		nichts_vom_haushalt(daten);
	});
	it('ein Raum, den es nicht gibt, ist nicht zu finden, und die Geräte ohne Raum haben eine eigene', async () => {
		await expect(holen('/einstellungen/raeume/erfunden', 'anna')).rejects.toMatchObject({ status: 404 });
		expect((await holen('/einstellungen/raeume/ohne', 'anna')).status).toBe(200);
		// Auch ob es ihn gibt, erfährt ein Kind so nicht.
		expect((await holen('/einstellungen/raeume/erfunden', 'ida')).kopf.get('location')).toBe('/einstellungen');
	});
	it('die Einrichtung als Datei gibt es nur für Erwachsene', async () => {
		expect((await holen('/einstellungen/einrichtung', 'anna')).status).toBe(200);
		await expect(holen('/einstellungen/einrichtung', 'ida')).rejects.toMatchObject({ status: 403 });
	});
});

describe('Nur die Daten (`__data.json`)', () => {
	const wege = [...new Set([...seiten, ...Object.keys(mit_aktionen).map(weg)])];
	it.each(wege)('%s: Ein Kind bekommt auch so nichts vom Haushalt, und ohne Anmeldung kommt gar nichts', async (w) => {
		for (const teil of ['alle', 'rahmen', 'seite'] as const) {
			const kind = await holen(adresse(w), 'ida', teil);
			if (kind.status === 200) nichts_vom_haushalt(kind.daten);
			else expect([kind.status, kind.kopf.get('location'), kind.daten], teil).toEqual([303, '/einstellungen', null]);
			// Was nur Erwachsenen gehört, gibt die Seite selbst nie her, auch wenn jemand nur nach ihr fragt.
			if (!FUER_ALLE.includes(w) && teil !== 'rahmen') expect(kind.status, teil).toBe(303);
			const niemand = await holen(adresse(w), undefined, teil);
			expect([niemand.status, niemand.kopf.get('location'), niemand.daten], teil).toEqual([303, expect.stringMatching(/^\/anmelden/), null]);
		}
	});
	it('Gegenprobe: Erwachsene bekommen darin das ganze Haus', async () => {
		const { daten } = await holen('/einstellungen/technik', 'anna', 'rahmen');
		expect(JSON.stringify(daten)).toContain('light.');
		expect(() => nichts_vom_haushalt(daten)).toThrow();
	});
});

describe('Alte Adressen', () => {
	it.each([
		['/einstellungen/geraete', '/einstellungen'],
		['/einstellungen/home-assistant', '/einstellungen/technik'],
		['/einstellungen/anmeldung', '/einstellungen/technik'],
		// So kommt man vom Anbieter zurück (routes/anmelden/rueckruf).
		['/einstellungen/anmeldung?verbunden', '/einstellungen/technik?verbunden']
	])('%s führt weiter nach %s, ein Kind zu seinem Konto', async (alt, neu) => {
		const [anna, ida] = [await holen(alt, 'anna'), await holen(alt, 'ida')];
		expect([anna.status, anna.kopf.get('location')]).toEqual([303, neu]);
		expect([ida.status, ida.kopf.get('location')]).toEqual([303, '/einstellungen']);
	});
});

describe('Jede Aktion', () => {
	// Formulare antworten auf alles, was nicht geht, mit 400 (lib/server/fehler.ts). Es zählt der Grund.
	const VERBOTEN = 'Das dürfen nur die Erwachsenen.';
	it('lehnt Kinder ab, außer es geht um sie selbst', async () => {
		const gesehen: string[] = [];
		for (const [datei, laden] of Object.entries(mit_aktionen)) {
			for (const aktion of Object.keys((await laden()).actions ?? {})) {
				gesehen.push(aktion);
				const { status, daten } = await rufen('POST', adresse(weg(datei)), { aktion, felder: { id: 'light.kueche_decke' }, cookies: kekse.ida });
				if (FUER_SICH.includes(aktion)) expect(daten.fehler, aktion).not.toBe(VERBOTEN);
				else expect([status, daten.fehler], `${weg(datei)} ${aktion}`).toEqual([400, VERBOTEN]);
			}
		}
		expect(gesehen).toEqual(expect.arrayContaining([...FUER_SICH, 'person_einladen', 'geraet', 'raum', 'laden', 'darf', 'schluessel_neu', 'oidc', 'setzen']));
	});
});

describe('Blätter', () => {
	it('haben je Stück eine eigene Kennung für ihr Formular: Gibt es sie zweimal auf der Seite, trifft „Sichern“ das falsche', () => {
		const quellen = Object.entries(import.meta.glob<string>('../src/**/*.svelte', { query: '?raw', import: 'default', eager: true }));
		expect(quellen.filter(([, text]) => /\sform=\{/.test(text)).length).toBeGreaterThan(5);
		for (const [datei, text] of quellen) expect(text, datei).not.toMatch(/\sform="|<form\b[^>]*\sid="/);
	});
});

describe('„Das ist“ an einem Antrieb', () => {
	type Antrieb = NonNullable<Eintrag['antrieb']>;
	const a = (ist: Antrieb['ist'], weil?: Antrieb['weil'], mehr: Partial<Antrieb> = {}): Antrieb => ({ ist, weil, erkannt: { ist }, ...mehr });
	const relais = { klasse: 'shutter', relais: true } as const;
	it('sagt, woran Hus es sieht, und nichts Falsches darüber, was in Home Assistant steht', () => {
		const text = (x: Antrieb) => antrieb_text(x, x.ist, 'Face ID').replace(/ Ein Tor öffnet nur.*/, '');
		expect(text(a('tor', 'garage'))).toBe('In Home Assistant steht nicht, was er ist. Weil er in der Garage hängt, hält Hus ihn für ein Tor.');
		expect(text(a('tor', 'garage', relais))).toBe('In Home Assistant heißt er Rollladen, aber an diesem Relais heißt alles so. Weil er in der Garage hängt, hält Hus ihn für ein Tor.');
		expect([text(a('tor', 'name')), text(a('tor', 'gesagt')), text(a('tor', 'frueher'))]).toEqual(['Das sieht Hus am Namen.', 'So ist es hier eingestellt.', 'Früher war das zu erkennen, inzwischen nicht mehr. Dabei bleibt es, bis du hier etwas anderes wählst.']);
	});
	it('fragt nach dem Tor, wo Hus einen Rollladen nur annimmt. Nennt ihn Home Assistant oder sein Name so, steht dort nichts mehr', () => {
		expect([a('rollladen', undefined, relais), a('rollladen'), a('rollladen', undefined, { klasse: 'shutter' })].map((x) => antrieb_text(x, 'rollladen', 'Face ID'))).toEqual([
			'In Home Assistant heißt er Rollladen, aber an diesem Relais heißt alles so. Hängt ein Tor daran, wähl es hier aus.',
			'In Home Assistant steht nicht, was er ist. Hängt ein Tor daran, wähl es hier aus.',
			'In Home Assistant heißt er Rollladen, sein Name klingt aber nach einem Eingang. Hängt ein Tor daran, wähl es hier aus.'
		]);
		expect([antrieb_text(a('rollladen', 'klasse', { klasse: 'shutter' }), 'rollladen', 'Face ID'), antrieb_text(a('rollladen', 'name'), 'rollladen', 'Face ID')]).toEqual(['', 'Das sieht Hus am Namen.']);
	});
	it('nennt, was folgt, sobald jemand etwas anderes wählt', () => expect(antrieb_text(a('rollladen', undefined, relais), 'markise', 'Face ID')).toBe('Eine Markise fährt nur einzeln, nie mit den Rollläden.'));
	it('lässt sich bestätigen, wo Hus es nur vermutet. Ein Rollladen nicht: Heißt er morgen „Garagentor“, soll das noch gelten', () => {
		expect([a('tor', 'name'), a('fenster', 'name'), a('markise', 'frueher'), a('tor', 'garage'), a('tor', 'klasse'), a('tor', 'gesagt'), a('tor', 'gruppe'), a('rollladen', 'name'), a('rollladen')].map(antrieb_stimmt)).toEqual(['ein Tor', 'ein Fenster', 'eine Markise', 'ein Tor', ...Array(5).fill(undefined)]);
	});
});

describe('Suche', () => {
	const eintrag = (id: string, art: Eintrag['art'], name: string, raum: string | null, werte: Partial<Eintrag> = {}): Eintrag => ({ id, art, name, ha_name: `EG ${name}`, raum, sichtbar: true, tuer: undefined, schalter: undefined, innen: undefined, nur_weg: undefined, freigabe: undefined, pflege: undefined, ...werte });
	const geraete = [
		eintrag('light.decke', 'licht', 'Decke', 'kueche'),
		eintrag('cover.terrasse', 'rollladen', 'Terrassentür', 'kueche'),
		eintrag('light.werkbank', 'licht', 'Werkbank', 'garage'),
		eintrag('switch.pumpe', 'schalter', 'Pumpe', 'garage', { sichtbar: false }),
		eintrag('person.anna', 'person', 'Anna', null),
		eintrag('person.ben', 'person', 'Ben', null)
	];
	const bereiche = [['kueche', 'Küche'], ['garage', 'Garage']].map(([id, name]) => ({ id, name, ha_name: name, sichtbar: true, gross: false }));
	const daten = { ich: { id: 'p' }, geraete, bereiche, personen: [{ id: 'p', anzeigename: 'Anna', benutzername: 'anna' }], ablaeufe: [{ id: 'nacht', name: 'Ins Bett gehen', titel: 'Gute Nacht', symbol: 'mond' }], mitteilungen: { maschinen: [{ id: 'm', name: 'Trockner', symbol: 'trockner', an: true }], ruhe: null, klingel: null, person: null, abwesend: [] } } as unknown as Parameters<typeof finden>[1];
	const suchen = (s: string) => finden(s, daten, new Set(geraete.filter((g) => g.sichtbar).map((g) => g.id)))!;
	const namen = (l: { name: string }[]) => l.map((x) => x.name);

	it('findet Lichtgruppen im passenden Raum und Symbole nur bei Geräten mit Auswahl', () => {
		expect(suchen('Ecken Küche').ziele.map((z) => z.href)).toEqual(['/einstellungen/raeume/kueche#licht']);
		expect(namen(suchen('Symbol Küche').geraete)).toEqual(['Decke']);
	});
	it('ohne Begriff ist es die Übersicht', () => {
		expect(finden('   ', daten, new Set())).toBeNull();
	});
	it('findet Umlaute auch ohne, und alle Wörter müssen passen, egal in welcher Reihenfolge', () => {
		expect(namen(suchen('turen').geraete)).toEqual([]);
		expect(namen(suchen('terrassentur').geraete)).toEqual(['Terrassentür']);
		expect(namen(suchen('kuche').raeume)).toEqual(['Küche']);
		expect(namen(suchen('küche licht').geraete)).toEqual(['Decke']);
		expect(namen(suchen('licht küche').geraete)).toEqual(['Decke']);
	});
	it('findet ein Gerät auch unter dem Namen und der Kennung in Home Assistant', () => {
		expect(namen(suchen('eg werkbank').geraete)).toEqual(['Werkbank']);
		expect(namen(suchen('light.werkbank').geraete)).toEqual(['Werkbank']);
	});
	it('findet unter „Innentür“ jede Tür, denn an ihr lässt es sich einstellen, und Kontakte ohne Klasse unter „Kontakt“', () => {
		const mit = [eintrag('binary_sensor.bad', 'oeffnung', 'Badtür', 'kueche', { form: 'tuer' }), eintrag('binary_sensor.f', 'oeffnung', 'Fenster', 'kueche', { form: 'fenster' }), eintrag('binary_sensor.k', 'oeffnung', 'KNX 4', null, { form: 'tuer', ohne_klasse: true, sichtbar: false }), eintrag('cover.d', 'tor', 'Dachfenster', null, { form: 'fenster' }), eintrag('cover.t', 'tor', 'Garagentor', 'garage')];
		const x = (s: string) => ((r) => [...r.geraete, ...r.uebrig].map((g) => g.name))(finden(s, { ...daten, geraete: mit }, new Set(mit.filter((g) => g.sichtbar).map((g) => g.id)))!);
		expect([x('innentur'), x('kontakt'), x('fenster')]).toEqual([['Badtür'], ['KNX 4'], ['Fenster', 'Badtür', 'Dachfenster']]);
		expect(x('tür'), 'Wer eine Tür sucht, will nicht jeden Kontakt sehen, bei dem niemand weiß, was er meldet').not.toContain('KNX 4');
		// Ein Fenster mit Antrieb steht bei den Fenstern, und was nach nichts klingt, ganz unten für sich.
		expect(nach_art(mit).map((a) => [a.name, namen(a.l)])).toEqual([['Tor und Schloss', ['Garagentor']], ['Fenster und Türen', ['Dachfenster', 'Badtür', 'Fenster']], ['Andere Kontakte', ['KNX 4']]]);
	});
	it('hält auseinander, was Hus zeigt und was nicht', () => {
		expect([namen(suchen('garage').geraete), namen(suchen('garage').uebrig)]).toEqual([['Werkbank'], ['Pumpe']]);
	});
	it('findet Einstellungen unter dem Wort, das jemand dafür hat', () => {
		const text = (s: string) => suchen(s).ziele.map((z) => z.text);
		expect(text('token')).toContain('Schlüssel für Programme');
		// Hier heißt es, wie das Gerät es nennt, gefunden wird es unter jedem der Wörter.
		for (const w of ['Face ID', 'Touch ID', 'Fingerabdruck', 'Windows Hello', 'Passkey']) expect(finden(w, daten, new Set(), { passkey_wort: 'Windows Hello' })!.ziele, w).toEqual([expect.objectContaining({ text: 'Windows Hello', wo: 'Konto', href: '/einstellungen/konto' })]);
		expect(text('hinzufügen')).toEqual(['Person einladen', 'Maschinen']);
		for (const w of ['push', 'Benachrichtigung', 'Nachtruhe']) expect(text(w), w).toEqual(['Mitteilungen']);
		for (const w of ['Spülmaschine', 'Trockner', 'fertig']) expect(text(w).sort(), w).toEqual(['Maschinen', 'Mitteilungen']);
		expect(text('gute nacht')[0]).toBe('Ins Bett gehen');
		expect(text('anna')).toEqual(['Anna']);
		// Auch wer nur in Home Assistant steht.
		expect(suchen('ben').ziele[0].href, 'vor „Benachrichtigung“').toBe('/einstellungen/personen?person=person.ben');
	});
	it('findet das Tablet auch ohne lokale Kennwörter', () => {
		const suche = (lokale_anzeige: boolean) => finden('tablet', { ...daten, lokale_anzeige }, new Set())!.ziele.map((z) => z.href);
		expect([suche(true), suche(false)]).toEqual([['/einstellungen/bildschirme'], ['/einstellungen/bildschirme']]);
	});
	it('findet die Apps in der Fernbedienung, wenn Hus einen Fernseher bedienen darf: Ist er aus, führt sonst nichts dorthin', () => {
		const mit = (begriff: string, tv: string | null) => finden(begriff, daten, new Set(), { fernseher: tv })!.ziele.filter((z) => z.wo === 'Apple\u00a0TV');
		for (const w of ['Apps', 'streaming', 'fernbedienung', 'Mediathek']) expect(mit(w, 'media_player.tv').map((z) => [z.text, z.href]), w).toEqual([['Apps in der Fernbedienung', '/fernbedienung/media_player.tv?apps']]);
		expect(mit('apps', null)).toEqual([]);
		expect(Object.keys(import.meta.glob('../src/routes/fernbedienung/*/+page.svelte'))).toEqual(['../src/routes/fernbedienung/[id]/+page.svelte']);
	});
	it('den Grundriss nennt sie nur, wo er sich in der App zurechtrücken lässt', () => {
		const texte = (im_plan: boolean) => finden('zimmer tauschen', daten, new Set(), { im_plan })!.ziele.map((z) => z.text);
		expect([texte(true), texte(false)]).toEqual([['Grundriss'], []]);
	});
	it('jeder Treffer führt auf eine Seite, die es gibt', () => {
		for (const b of 'abcdefghijklmnopqrstuvwxyz') for (const z of suchen(b).ziele) expect(seiten, z.href).toContain(z.href.split(/[?#]/)[0]);
	});
	it('Personen stehen nie zwischen den Geräten', () => {
		expect(namen(suchen('anna').geraete)).toEqual([]);
		expect(nach_art(geraete).flatMap((a) => namen(a.l))).toEqual(['Terrassentür', 'Decke', 'Werkbank', 'Pumpe']);
	});
});

describe('Personen', () => {
	const konto = (id: string, anzeigename: string) => ({ id, anzeigename, benutzername: id, rolle: 'alles', art: null, passwort: true, passkeys: 0 });
	const in_ha = (id: string, name: string, werte = {}) => ({ id, art: 'person', name, ha_name: name, raum: null, sichtbar: true, nur_weg: false, ...werte });
	const wer = (personen: unknown[], geraete: unknown[]) => menschen({ ich: { id: 'a' }, personen, geraete } as Parameters<typeof menschen>[0]).map((m) => [m.name, m.konto?.id ?? null, m.da?.id ?? null]);
	/** Konten und Personen, jeweils nur Namen; heraus kommt, wer zu wem gehört. */
	const paare = (konten: string[], personen: (string | string[])[]) => {
		const p = personen.map((x, i) => ({ id: String(i), namen: [x].flat() }));
		return [...zuordnen(konten.map((n) => ({ id: n, namen: [n] })), p)].map(([k, id]) => [k, p[Number(id)].namen[0]]);
	};

	it('mit Konto und in Home Assistant ist jemand eine Zeile, am Vornamen erkannt', () => {
		expect(wer([konto('a', 'Anna Muster'), konto('c', 'Carla')], [in_ha('person.anna', 'Anna'), in_ha('person.ben', 'Ben')])).toEqual([['Anna Muster', 'a', 'person.anna'], ['Carla', 'c', null], ['Ben', null, 'person.ben']]);
	});
	it('ein Bildschirm gehört auch bei gleichem Namen zu keiner Person in Home Assistant', () => {
		const wand = { ...konto('w', 'Anna'), rolle: 'anzeige' };
		expect(wer([wand, konto('a', 'Anna')], [in_ha('person.anna', 'Anna')])).toEqual([['Anna', 'w', null], ['Anna', 'a', 'person.anna']]);
	});
	it('zwei verschiedene Annas sind zwei Zeilen: Wer die eine ausblendet, meint nicht die andere', () => {
		expect(wer([konto('a', 'Anna Müller')], [in_ha('person.anna', 'Anna Schmidt')])).toEqual([['Anna Müller', 'a', null], ['Anna Schmidt', null, 'person.anna']]);
	});
	it.each([
		['derselbe ganze Name zählt zuerst', ['Anna A.', 'Anna B.'], ['Anna B.', 'Anna A.'], [['Anna A.', 'Anna A.'], ['Anna B.', 'Anna B.']]],
		['ein Vorname, den zwei Konten haben, entscheidet nichts', ['Anna A.', 'Anna B.'], ['Anna'], []],
		['auch nicht, wenn ihn zwei Personen haben', ['Anna'], ['Anna Müller', 'Anna Schmidt'], []],
		['zwei, die ganz gleich heißen, auch nicht', ['Anna'], ['Anna', 'Anna'], []],
		['ist eine Anna am ganzen Namen erkannt, bleibt die zweite für sich', ['Anna Müller', 'Anna'], ['Anna Müller', 'Anna Schmidt'], [['Anna Müller', 'Anna Müller']]],
		['eine Initiale passt', ['Anna M.'], ['Anna Müller'], [['Anna M.', 'Anna Müller']]],
		['eine falsche nicht', ['Anna S.'], ['Anna Müller'], []],
		['zwei Buchstaben sind keine Initiale', ['Anna Mü'], ['Anna Müller'], []],
		['Müller ist nicht Müllerin', ['Anna Müller'], ['Anna Müllerin'], []],
		['und nicht Müller-Schmidt', ['Anna Müller'], ['Anna Müller-Schmidt'], []],
		['in Hus nur „Anna“, in Home Assistant Anna Schmidt: nicht Anna Müller', ['Anna Müller'], [['Anna', 'Anna Schmidt']], []],
		['umgekehrt auch nicht', ['Anna Müller'], [['Anna Schmidt', 'Anna']], []],
		['und selbst dann nicht, wenn sie in Hus gleich heißen', ['Anna Müller'], [['Anna Müller', 'Anna Schmidt']], []],
		['hat das Konto keinen Nachnamen, widerspricht nichts', ['Anna'], [['Anna', 'Anna Schmidt']], [['Anna', 'Anna']]],
		['ein zweiter Vorname stört nicht', ['Anna Maria Müller'], ['Anna Müller'], [['Anna Maria Müller', 'Anna Müller']]],
		['groß und klein und Leerzeichen zählen nicht', ['anna  müller'], ['Anna Müller'], [['anna  müller', 'Anna Müller']]],
		['wer keinen Namen hat, gehört zu niemandem', [''], ['', 'Anna'], []],
		['wer in Hus anders heißt, wird am Namen in Home Assistant erkannt', ['Anna Müller'], [['Mama', 'Anna']], [['Anna Müller', 'Mama']]]
	] as [string, string[], (string | string[])[], string[][]][])('%s', (_, konten, personen, erwartet) => {
		expect(paare(konten, personen)).toEqual(erwartet);
	});
	it('das Bild bei „Wer ist da“ folgt derselben Regel, und wen Hus nicht zeigt, den nennt es auch hier nicht', async () => {
		const oben = async (name: string) => {
			const e = { locals: { benutzer: leute.anna, ingressPfad: '' }, depends: () => undefined, cookies: { get: () => undefined }, request: new Request('https://hus.test') };
			await db.update(benutzer).set({ anzeigename: name }).where(eq(benutzer.id, leute.anna.id));
			return ((await ganz_oben(e as never)) as { gesichter: Record<string, string> }).gesichter;
		};
		await db.insert(benutzerBild).values({ benutzerId: leute.anna.id, mime: 'image/png', daten: new Uint8Array([1]) });
		const zeigen = (sichtbar: string) => rufen('POST', '/einstellungen/geraete', { aktion: 'geraet', felder: { id: 'person.anna', sichtbar }, cookies: kekse.anna });
		expect(Object.keys(await oben('Anna Müller')).sort()).toEqual([leute.anna.id, 'person.anna'].sort());
		await zeigen('aus');
		expect(Object.keys(await oben('Anna Müller'))).toEqual([leute.anna.id]);
		await zeigen('an');
		// In Home Assistant steht „Anna“. Heißt das Konto anders, gehört das Bild nicht dorthin.
		expect(Object.keys(await oben('Johanna'))).toEqual([leute.anna.id]);
		await db.update(benutzer).set({ anzeigename: 'Anna' }).where(eq(benutzer.id, leute.anna.id));
	});
	it('ohne Konto und nicht auf „Jetzt“ gehört jemand nicht dazu', () => {
		const l = menschen({ ich: { id: 'a' }, personen: [konto('a', 'Anna')], geraete: [in_ha('person.besuch', 'Besuch', { sichtbar: false }), in_ha('person.ben', 'Ben')] } as unknown as Parameters<typeof menschen>[0]);
		expect(l.filter(gehoert_dazu).map((m) => m.name)).toEqual(['Anna', 'Ben']);
	});
});

describe('Zurück', () => {
	const haus = h([], [r('kueche', { name: 'Küche' })]);
	const url = (p: string) => new URL(p, 'https://hus.test');
	const laden = async () => {
		const { merken, verlauf } = await browser.laden<typeof import('#lib/verlauf.svelte')>('/src/lib/verlauf.svelte.ts');
		return { merken, verlauf, wohin: () => zurueck_nach(verlauf.davor, haus) };
	};

	it('führt in den Raum, aus dem jemand kam, auch nach einem Umweg', async () => {
		const { merken, verlauf, wohin } = await laden();
		merken(url('/raeume'), 'enter');
		merken(url('/raeume/kueche'), 'link');
		merken(url('/einstellungen/raeume/kueche'), 'link');
		expect(wohin()).toEqual({ href: '/raeume/kueche', text: 'Küche' });
		merken(url('/einstellungen/leuchten?raum=kueche'), 'link');
		expect(wohin()).toEqual({ href: '/einstellungen/raeume/kueche', text: 'Küche' });
		merken(url('/einstellungen/raeume/kueche'), 'popstate', -1);
		expect(wohin()).toEqual({ href: '/raeume/kueche', text: 'Küche' });
		merken(url('/raeume/kueche'), 'popstate', -1);
		expect(verlauf.davor).toBe('/raeume');
	});
	it('stimmt auch, wenn dazwischen Einträge liegen, die keine Seite sind', async () => {
		const { merken, verlauf } = await laden();
		merken(url('/tueren'), 'enter');
		merken(url('/einstellungen'), 'link');
		merken(url('/einstellungen/leuchten'), 'link');
		// Eine Lampe war ausgewählt: Der Browser zählt einen Eintrag mehr, als hier Seiten stehen.
		merken(url('/einstellungen'), 'popstate', -2);
		expect(verlauf.davor).toBe('/tueren');
	});
	it('ohne Verlauf geht es zur Übersicht', async () => {
		const { merken, wohin } = await laden();
		merken(url('/einstellungen/personen'), 'enter');
		expect(wohin()).toEqual({ href: '/einstellungen', text: 'Einstellungen' });
	});
});
