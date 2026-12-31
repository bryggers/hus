/**
 * Türen, Tore und Schlösser, wie sie in fremden Häusern vorkommen, geschaltet am nachgespielten Home Assistant (`fremd`): ohne Klasse, ohne
 * Rückmeldung, mit Code, mit Falle, aus fremden Integrationen. Gemessen wird, was dort ankommt. Was Hus daraus macht, ohne zu
 * schalten: tests/zugaenge.test.ts.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { spielhaus, TOKEN, type Spielhaus } from '../werkzeuge/spielhaus';
import { konfig_bilden, konfig_setzen } from '#lib/server/anmeldung_konfig';
import { auswahl, geraet_anpassen, raum_anpassen } from '#lib/server/anpassen';
import { schluessel_anlegen } from '#lib/server/api_schluessel';
import { fahrten } from '#lib/server/auftraege';
import { sitzung_anlegen } from '#lib/server/auth';
import { db } from '#lib/server/db';
import { geraet, protokoll, raum, zugang, type Benutzer } from '#lib/server/db/schema';
import { einrichtung_ausgeben, einrichtung_laden } from '#lib/server/einrichtung';
import { einstellung_lesen } from '#lib/server/einstellung';
import { gibt_einlass, haus, haus_beenden, neu_einlesen, verbinden } from '#lib/server/haus';
import { serverzeit } from '#lib/server/live';
import { planen } from '#lib/server/plan';
import { ausfuehren } from '#lib/server/schalten';
import { haus_json } from '#lib/server/uebersicht';
import { gestellte_zeit } from './gestellte_zeit';
import { bis, leeren, person, rufen } from './hilfe';
import { nachgebautes_geraet } from './passkey_geraet';

let s: Spielhaus;
let erwachsen: string;
let kind: string;
let key: string;
const iphone = nachgebautes_geraet('https://hus.test');
const g = (id: string) => haus().geraete[id];
const post = (body: unknown, id = erwachsen) => rufen('POST', '/schalten', { cookies: { hus_sitzung: id }, body });
const api = (body: unknown) => rufen('POST', '/api/v1/schalten', { kopf: { authorization: `Bearer ${key}` }, herkunft: null, body });
/** Mit Face ID. */
const mit_gesicht = async (body: { id: string; was: string; wert?: number }) => {
	const { daten } = await post(body);
	expect(daten.freigabe, JSON.stringify(daten)).toBeTruthy();
	return post({ ...body, beweis: iphone.zustimmen(daten.freigabe) });
};
const ging = () => s.aufrufe.map((x) => `${x.domain}.${x.service} ${x.ziel.join(' ')}`);
const eintraege = async () => (await db.select().from(protokoll)).map((p) => p.text);

gestellte_zeit();
beforeAll(async () => {
	for (const art of ['log', 'warn', 'error'] as const) vi.spyOn(console, art).mockImplementation(() => {});
	konfig_setzen(konfig_bilden({}));
	await leeren();
	s = await spielhaus({ tempo: 0.02, zeit: 'abend', fremd: true });
	await db.insert(zugang).values({ dienst: 'home_assistant', url: s.url, schluessel: TOKEN });
	await verbinden();
	await bis(() => haus().leitung === 'ja');
	const anna: Benutzer = await person('Anna');
	erwachsen = (await sitzung_anlegen(anna.id)).id;
	kind = (await sitzung_anlegen((await person('Ida', { rolle: 'kind' })).id)).id;
	key = (await schluessel_anlegen({ name: 'Skript', bereich: 'haushalt', von: anna.id })).klartext;
	const { daten } = await rufen('POST', '/passkey', { cookies: { hus_sitzung: erwachsen }, body: { was: 'beginnen' } });
	await rufen('POST', '/passkey', { cookies: { hus_sitzung: erwachsen }, body: { was: 'abschliessen', name: 'iPhone', antwort: iphone.anlegen(daten.anlegen) } });
	// Wie nach ein paar Minuten: Gleich nach dem Start weiß Hus von keinem Antrieb, ob er steht.
	(fahrten as unknown as { seit: number }).seit = serverzeit() - 600_000;
});
afterAll(async () => {
	haus_beenden();
	await s.schliessen();
	konfig_setzen(undefined);
	vi.restoreAllMocks();
});
beforeEach(async () => {
	await db.delete(protokoll);
	s.aufrufe.length = 0;
});

describe('Ein Tor, das Home Assistant nicht so nennt,', () => {
	it('geht nicht mit den Rollläden des Raums auf, nicht für Kinder und nicht für Programme', async () => {
		expect([g('cover.kanal_1').art, g('cover.kanal_2').art]).toEqual(['tor', 'tor']);
		expect((await post({ id: 'raum:garage', was: 'pos', wert: 100 }, kind)).status).toBe(200);
		expect((await api({ id: 'haus', was: 'pos', wert: 100 })).status).toBe(200);
		expect(ging().filter((x) => /kanal|dachfenster|markise|hoftor|garagentor/.test(x))).toEqual([]);
		for (const id of ['cover.kanal_1', 'cover.kanal_2', 'cover.dachfenster']) {
			expect([(await post({ id, was: 'auf' }, kind)).status, (await post({ id, was: 'pos', wert: 100 })).status, (await api({ id, was: 'auf' })).status], id).toEqual([400, 400, 403]);
		}
	});
	it('auch die Garagentür am Relais nicht. Steht sie offen, sagt Hus das', async () => {
		expect((await post({ id: 'raum:garten', was: 'pos', wert: 100 }, kind)).status).toBe(200);
		expect([ging(), g('cover.shelly_3').art]).toEqual([[], 'tor']);
		s.setzen('cover.shelly_3', 'open', { current_position: 60 });
		await bis(() => haus_json(haus()).offen.some((x) => x.id === 'cover.shelly_3'));
		s.setzen('cover.shelly_3', 'closed', { current_position: 0 });
		await bis(() => g('cover.shelly_3').stand === 'zu');
	});
	it('öffnet mit Face ID, und es steht im Protokoll', async () => {
		s.aufrufe.length = 0;
		expect((await mit_gesicht({ id: 'cover.dachfenster', was: 'auf' })).status).toBe(200);
		expect(ging()).toEqual(['cover.open_cover cover.dachfenster']);
		await bis(async () => (await eintraege()).includes('Dachfenster Dachboden geöffnet'));
		expect(haus_json(haus()).offen.find((x) => x.id === 'cover.dachfenster')).toMatchObject({ art: 'fenster', stand: 'offen' });
		// Zu geht ohne.
		expect((await post({ id: 'cover.dachfenster', was: 'zu' })).status).toBe(200);
		await bis(() => g('cover.dachfenster').stand === 'zu');
	});
});

describe('Eine Markise', () => {
	it('fährt nur einzeln, und nicht für Kinder', async () => {
		expect((await post({ id: 'raum:garten', was: 'pos', wert: 100 })).status).toBe(200);
		expect(ging()).toEqual([]);
		expect((await post({ id: 'cover.markise', was: 'pos', wert: 100 }, kind)).status).toBe(400);
		expect((await post({ id: 'cover.markise', was: 'pos', wert: 100 })).status).toBe(200);
		expect(ging()).toEqual(['cover.open_cover cover.markise']);
		await bis(() => g('cover.markise').faehrt === 'auf');
		expect((await post({ id: 'cover.markise', was: 'stopp' })).status).toBe(200);
		expect(ging()[1]).toBe('cover.stop_cover cover.markise');
	});
});

describe('Ein Rollladen ohne Rückmeldung', () => {
	it('fährt hoch, herunter und hält an, obwohl niemand weiß, wie er steht', async () => {
		expect(g('cover.funk')).toMatchObject({ art: 'rollladen', weg: false, pos: null, vermutet: 'unbekannt', ohne_stellung: true });
		for (const [body, ruf] of [[{ was: 'pos', wert: 100 }, 'open_cover'], [{ was: 'stopp' }, 'stop_cover'], [{ was: 'pos', wert: 0 }, 'close_cover']] as const) {
			s.aufrufe.length = 0;
			expect((await post({ id: 'cover.funk', ...body }, kind)).status, ruf).toBe(200);
			expect(ging()).toEqual([`cover.${ruf} cover.funk`]);
		}
	});
	it('hält auch an, wenn ihn jemand am Handsender losgeschickt hat', async () => {
		vi.spyOn(fahrten, 'vielleicht').mockReturnValueOnce(false);
		expect((await post({ id: 'cover.funk', was: 'stopp' }, kind)).status).toBe(200);
		expect(ging()).toEqual(['cover.stop_cover cover.funk']);
	});
	it('kennt keine Prozente. Im Raum fahren dann nur die anderen dorthin', async () => {
		expect(await post({ id: 'cover.funk', was: 'pos', wert: 50 })).toMatchObject({ status: 400, daten: { fehler: 'Rollladen Küche kennt nur ganz auf und ganz zu.' } });
		const r = await api({ id: 'raum:kueche', was: 'pos', wert: 50 });
		expect(r).toMatchObject({ status: 200, daten: { ausgelassen: [{ id: 'cover.funk', grund: 'nur_ganz' }] } });
		expect(ging()).toEqual(['cover.set_cover_position cover.kueche']);
		s.aufrufe.length = 0;
		await bis(() => g('cover.kueche').pos === 50 && !g('cover.kueche').faehrt);
		expect((await post({ id: 'raum:kueche', was: 'pos', wert: 0 }, kind)).status).toBe(200);
		expect(ging().sort()).toEqual(['cover.close_cover cover.funk', 'cover.close_cover cover.kueche']);
	});
});

describe('Ein Tor, dessen Stand Home Assistant nur annimmt,', () => {
	it('gilt nie als zu', () => {
		expect(g('cover.hoftor')).toMatchObject({ stand: null, vermutet: 'zu', weg: false });
		const j = haus_json(haus());
		expect(j.ungewiss.map((x) => x.id)).toEqual(['cover.einfahrt', 'cover.hoftor', 'lock.seite']);
		expect(j.alles_zu).not.toBe(true);
	});
	it('geht in beide Richtungen, aber nur mit Face ID: „Schließen“ öffnet es vielleicht', async () => {
		for (const [was, ruf] of [['zu', 'close_cover'], ['auf', 'open_cover'], ['zu', 'close_cover']] as const) {
			s.aufrufe.length = 0;
			expect((await post({ id: 'cover.hoftor', was }, kind)).status).toBe(400);
			expect(await api({ id: 'cover.hoftor', was })).toMatchObject({ status: 403 });
			expect(ging()).toEqual([]);
			expect((await mit_gesicht({ id: 'cover.hoftor', was })).status).toBe(200);
			expect(ging(), was).toEqual([`cover.${ruf} cover.hoftor`]);
			await bis(() => g('cover.hoftor').vermutet === (was === 'zu' ? 'zu' : 'offen'));
		}
		// Was daraus wurde, weiß niemand, und so steht es auch da.
		expect((await eintraege()).sort()).toEqual(['Hoftor: Schließen angefordert', 'Hoftor: Schließen angefordert', 'Hoftor: Öffnen angefordert']);
		// Gleich noch einmal dasselbe geht nicht hinaus: Manches Tor kennt nur einen Impuls und hielte damit an.
		expect((await mit_gesicht({ id: 'cover.hoftor', was: 'zu' })).status).toBe(200);
		expect(ging()).toEqual(['cover.close_cover cover.hoftor']);
	});
	it('Ein Garagentor, zu dem Home Assistant für immer „unknown“ sagt, lässt sich auch so bedienen, mit Face ID', async () => {
		s.setzen('cover.kanal_2', 'unknown', { current_position: undefined });
		await bis(() => g('cover.kanal_2').vermutet === 'unbekannt');
		expect((await api({ id: 'cover.kanal_2', was: 'zu' })).status).toBe(403);
		for (const [was, ruf, hin] of [['zu', 'close_cover', 'zu'], ['auf', 'open_cover', 'auf'], ['auf', 'open_cover', 'auf']] as const) {
			s.aufrufe.length = 0;
			expect((await mit_gesicht({ id: 'cover.kanal_2', was })).status).toBe(200);
			await bis(() => g('cover.kanal_2').faehrt === hin);
			expect(ging()).toEqual([`cover.${ruf} cover.kanal_2`]);
			// Vielleicht schließt es danach jemand mit dem Handsender. Auch „Öffnen“ geht deshalb noch einmal hinaus.
			await bis(() => g('cover.kanal_2').vermutet === 'unbekannt' && !g('cover.kanal_2').faehrt);
		}
		// Was daraus wurde, weiß bei „Schließen“ niemand. Dass es aufging, meldete es selbst.
		await bis(async () => (await eintraege()).includes('Kanal 2 Garage: Schließen angefordert, nicht bestätigt'));
		expect((await eintraege()).filter((x) => x === 'Kanal 2 Garage geöffnet')).toHaveLength(2);
	});
	it('Weiß Home Assistant es nur kurz nicht, ist es danach so lange zu wie davor', async () => {
		const davor = g('cover.garagentor');
		expect([davor.stand, davor.seit < serverzeit() / 1000 - 60]).toEqual(['zu', true]);
		for (const weg of ['unknown', 'unavailable', 'unknown']) {
			s.setzen('cover.garagentor', weg);
			await bis(() => g('cover.garagentor').stand === null);
		}
		s.setzen('cover.garagentor', 'closed');
		await bis(() => g('cover.garagentor').stand === 'zu');
		expect(g('cover.garagentor').seit).toBe(davor.seit);
	});
	it.each([true, false])('Meldet ein Garagentor mitten in der Fahrt kurz „unknown“, fährt es vielleicht weiter: „Stopp“ geht hinaus, und im Protokoll steht, wie es ausging (Stopp: %s)', async (stopp) => {
		const tor = 'cover.garagentor';
		s.setzen(tor, 'open', { current_position: 100 });
		await bis(() => g(tor).stand === 'offen' && !g(tor).faehrt);
		// Sonst führe es hier von selbst zu Ende.
		s.taub.add(tor);
		expect((await post({ id: tor, was: 'zu' })).status).toBe(200);
		s.setzen(tor, 'closing', { current_position: 80 });
		await bis(() => g(tor).faehrt === 'zu');
		s.setzen(tor, 'unknown', { current_position: undefined });
		await bis(() => g(tor).vermutet === 'unbekannt');
		expect(g(tor).fahrten![tor] % 1, 'Die Fahrt ist noch nicht zu Ende').toBe(0.5);
		if (stopp) {
			expect((await post({ id: tor, was: 'stopp' })).status).toBe(200);
			expect(ging()).toEqual([`cover.close_cover ${tor}`, `cover.stop_cover ${tor}`]);
			s.setzen(tor, 'open', { current_position: 70 });
			await bis(async () => (await eintraege()).includes('Garagentor angehalten'));
		}
		s.setzen(tor, 'closed', { current_position: 0 });
		if (!stopp) await bis(async () => (await eintraege()).includes('Garagentor geschlossen'));
		await bis(() => g(tor).stand === 'zu');
		s.taub.delete(tor);
	});
	it('Nimmt Home Assistant den Stand erst seit eben nur an, geht „Schließen“ trotzdem nicht ohne Face ID hinaus', async () => {
		s.setzen('cover.kanal_2', 'open', { current_position: 100 });
		await bis(() => g('cover.kanal_2').stand === 'offen');
		// Beim Planen gilt es noch als offen und meldet sich zurück.
		const h = haus();
		s.setzen('cover.kanal_2', 'open', { assumed_state: true });
		await bis(() => g('cover.kanal_2').vermutet === 'offen');
		await expect(ausfuehren(planen(h, 'alles', { id: 'cover.kanal_2', was: 'zu' }).rufe, 'tor', false)).rejects.toThrow('mit Passkey');
		expect(ging()).toEqual([]);
		s.setzen('cover.kanal_2', 'closed', { assumed_state: undefined, current_position: 0 });
		await bis(() => g('cover.kanal_2').stand === 'zu');
	});
	it('Gleich nach dem Start weiß Hus von keinem, ob es fährt. „Stopp“ ließe ein ruhendes Tor vielleicht los: Hus sagt das, statt es zu schicken', async () => {
		const [uhr, tor] = [fahrten as unknown as { seit: number }, 'cover.einfahrt'];
		const davor = uhr.seit;
		uhr.seit = serverzeit();
		try {
			expect(await post({ id: tor, was: 'stopp' })).toMatchObject({ status: 400, daten: { fehler: 'Ob Einfahrtstor fährt, weiß Hus nicht, und mit „Stopp“ führe es vielleicht los. Es ging nichts hinaus.' } });
			expect(ging()).toEqual([]);
			await bis(async () => !(await eintraege()).length);
			// Einen Rollladen hält es an: Er führe damit höchstens ein Stück.
			expect((await post({ id: 'cover.funk', was: 'stopp' })).status).toBe(200);
			// Hat Hus das Tor selbst losgeschickt, geht es natürlich.
			expect((await mit_gesicht({ id: tor, was: 'auf' })).status).toBe(200);
			expect((await post({ id: tor, was: 'stopp' })).status).toBe(200);
			expect(ging()).toEqual(['cover.stop_cover cover.funk', `cover.open_cover ${tor}`, `cover.stop_cover ${tor}`]);
		} finally {
			uhr.seit = davor;
		}
	});
	it('„Stopp“ gibt es nur, wo der Antrieb es kann', async () => {
		expect(await post({ id: 'cover.hoftor', was: 'stopp' })).toMatchObject({ status: 400, daten: { fehler: 'Hoftor lässt sich unterwegs nicht anhalten.' } });
		s.setzen('cover.hoftor', 'closed', { supported_features: 11 });
		await bis(() => !g('cover.hoftor').ohne_stopp);
		expect((await api({ id: 'cover.hoftor', was: 'stopp' })).status, 'Es könnte damit losfahren').toBe(403);
		expect(ging()).toEqual([]);
		s.setzen('cover.hoftor', 'closed', { supported_features: 3 });
	});
	it('auch ein Garagentor ohne „Stopp“ sagt es gleich, statt einen Knopf zu haben, der nichts tut', async () => {
		s.setzen('cover.garagentor', 'opening', { supported_features: 3 });
		await bis(() => g('cover.garagentor').faehrt === 'auf');
		expect(await post({ id: 'cover.garagentor', was: 'stopp' })).toMatchObject({ status: 400, daten: { fehler: 'Garagentor lässt sich unterwegs nicht anhalten.' } });
		expect(ging()).toEqual([]);
		s.setzen('cover.garagentor', 'closed', { supported_features: undefined, current_position: 0 });
		await bis(() => g('cover.garagentor').stand === 'zu');
	});
});

describe('Ein Schloss', () => {
	it('sagt vor Face ID, dass ihm in Home Assistant der Standardcode fehlt', async () => {
		expect(g('lock.pin').code_fehlt).toBe(true);
		for (const was of ['auf', 'ab']) expect(await post({ id: 'lock.pin', was })).toMatchObject({ status: 400, daten: { fehler: expect.stringContaining('„Standardcode“') } });
		expect(ging()).toEqual([]);
	});
	it('in einer Gruppe, in der niemand jeden Riegel kennt, gilt nie als abgeschlossen. Abschließen fragt nach Face ID und kommt dann auch an', async () => {
		expect([g('lock.seite'), g('lock.seite_oben')]).toMatchObject([{ zu: null, vermutet: 'zu' }, undefined]);
		expect(haus_json(haus()).schloesser.find((x) => x.id === 'lock.seite')).toMatchObject({ stand: null });
		s.setzen('lock.seite', 'unlocked');
		await bis(() => g('lock.seite').zu === false);
		expect((await api({ id: 'lock.seite', was: 'ab' })).status).toBe(403);
		expect((await mit_gesicht({ id: 'lock.seite', was: 'ab' })).status).toBe(200);
		expect(ging()).toEqual(['lock.lock lock.seite']);
	});
	it('eines Autos zählt nicht mit: „Alles abgeschlossen“ hieße es sonst nie', () => {
		expect([g('lock.auto'), haus_json(haus()).schloesser.some((x) => x.id === 'lock.auto')]).toEqual([undefined, false]);
	});
	it('mit Standardcode geht wie jedes andere, und den Code kennt Hus nicht', async () => {
		expect(g('lock.gemerkt').code_fehlt).toBeUndefined();
		expect((await mit_gesicht({ id: 'lock.gemerkt', was: 'auf' })).status).toBe(200);
		expect(ging()).toEqual(['lock.unlock lock.gemerkt']);
		expect(JSON.stringify([haus(), await auswahl(false), s.aufrufe])).not.toContain('1234');
		// Erst wenn es offen ist: Sonst meldet es sich noch, während der nächste Test es schon wieder zuschließt.
		await bis(() => g('lock.gemerkt').zu === false && !g('lock.gemerkt').faehrt);
	});
	it('Nimmt jemand den Code dort eben erst heraus, sagt es Hus danach', async () => {
		s.setzen('lock.gemerkt', 'locked', { code_format: '^\\d{6}$' });
		await bis(() => g('lock.gemerkt').zu === true);
		expect(await mit_gesicht({ id: 'lock.gemerkt', was: 'auf' })).toMatchObject({ status: 400, daten: { fehler: expect.stringContaining('Hintertür verlangt einen Code') } });
	});
	it('mit dem Türkontakt am selben Gerät schließt nicht ab, solange die Tür offen steht', async () => {
		expect(await post({ id: 'lock.nuki', was: 'ab' })).toMatchObject({ status: 400, daten: { fehler: 'Wohnungstür steht noch offen.' } });
		expect(ging()).toEqual([]);
		expect(haus_json(haus()).schloesser.find((x) => x.id === 'lock.nuki')).toMatchObject({ stand: 'offen', tuer: 'offen' });
		s.setzen('binary_sensor.nuki', 'off');
		await bis(() => g('lock.nuki').kontakt?.stand === 'zu');
		expect((await post({ id: 'lock.nuki', was: 'ab' })).status).toBe(200);
		await bis(() => g('lock.nuki').zu === true);
	});
	it('zieht auf Wunsch auch die Falle, immer mit Face ID und mit Eintrag', async () => {
		expect([g('lock.nuki').falle, g('lock.pin').falle]).toEqual([true, undefined]);
		expect([(await post({ id: 'lock.nuki', was: 'oeffnen' }, kind)).status, (await api({ id: 'lock.nuki', was: 'oeffnen' })).status, (await post({ id: 'lock.garagentuer', was: 'oeffnen' })).status]).toEqual([400, 403, 400]);
		expect(ging()).toEqual([]);
		expect((await mit_gesicht({ id: 'lock.nuki', was: 'oeffnen' })).status).toBe(200);
		expect(ging()).toEqual(['lock.open lock.nuki']);
		await bis(async () => (await eintraege()).includes('Wohnungstür geöffnet'));
		await bis(() => g('lock.nuki').zu === false && !g('lock.nuki').faehrt);
	});
});

describe('Eine Szene, in der ein Türöffner steckt,', () => {
	it('startet kein Kind und kein Programm, auch wenn sie davon nichts sagt und die Kennung vom Treppenlicht stammt', async () => {
		const start = { id: 'scene.heimkommen', was: 'an' };
		expect([(await post(start, kind)).status, (await api(start)).status]).toEqual([400, 403]);
		expect(ging()).toEqual([]);
		expect((await mit_gesicht(start)).status).toBe(200);
		expect(ging()).toEqual(['scene.turn_on scene.heimkommen']);
	});
});

it('Hinter einem Schloss oder Licht steckt manchmal ein Schalter, den jemand in Home Assistant so anzeigen lässt. Als was, zählt mehr als sein Name', async () => {
	expect([gibt_einlass('switch.relais_3'), gibt_einlass('switch.torlampe')]).toEqual([true, false]);
	expect((await auswahl(false)).geraete.filter((x) => ['switch.relais_3', 'switch.torlampe'].includes(x.id)).map((x) => x.freigabe)).toEqual([true, false]);
});

describe('Eine Szene aus einer fremden Integration', () => {
	it('steht nicht da, und niemand startet sie', async () => {
		expect(g('scene.garage_auf')).toBeUndefined();
		for (const r of [await post({ id: 'scene.garage_auf', was: 'an' }, kind), await api({ id: 'scene.garage_auf', was: 'an' })]) expect(r.status).toBe(404);
		expect(ging()).toEqual([]);
	});
	it('eingeblendet fragt sie, bis jemand bestätigt, dass sie keine Tür öffnet', async () => {
		const fragt = vi.fn(async () => {});
		await geraet_anpassen('scene.garage_auf', { sichtbar: true }, fragt);
		expect([fragt.mock.calls.length, g('scene.garage_auf').freigabe]).toEqual([0, true]);
		expect([(await post({ id: 'scene.garage_auf', was: 'an' }, kind)).status, (await api({ id: 'scene.garage_auf', was: 'an' })).status]).toEqual([400, 403]);
		await expect(geraet_anpassen('scene.garage_auf', { freigabe: false }, async () => Promise.reject(new Error('nein')))).rejects.toThrow('nein');
		expect(gibt_einlass('scene.garage_auf')).toBe(true);
		await geraet_anpassen('scene.garage_auf', { freigabe: false }, fragt);
		expect([fragt.mock.calls.length, g('scene.garage_auf').freigabe]).toEqual([1, undefined]);
		expect((await db.select().from(geraet).where(eq(geraet.id, 'scene.garage_auf')))[0].angaben).toEqual({ freigabe: false });
		expect((await post({ id: 'scene.garage_auf', was: 'an' }, kind)).status).toBe(200);
		await geraet_anpassen('scene.garage_auf', { freigabe: true }, fragt);
		expect([fragt.mock.calls.length, g('scene.garage_auf').freigabe]).toEqual([1, true]);
	});
});

describe('In den Einstellungen', () => {
	const NEIN = async () => Promise.reject(new Error('nein'));
	const JA = async () => {};
	const eintrag = async (id: string) => (await auswahl(false)).geraete.find((x) => x.id === id)!;
	it('lässt sich ein Antrieb richtigstellen: mehr Schutz ohne Nachfrage, weniger nur mit', async () => {
		expect((await eintrag('cover.kanal_1')).antrieb).toMatchObject({ ist: 'tor', weil: 'name' });
		await expect(geraet_anpassen('cover.kanal_1', { ist: 'rollladen' }, NEIN)).rejects.toThrow('nein');
		expect(g('cover.kanal_1').art).toBe('tor');
		await geraet_anpassen('cover.kanal_1', { ist: 'rollladen' }, JA);
		expect([g('cover.kanal_1').art, (await eintrag('cover.kanal_1')).antrieb!.weil]).toEqual(['rollladen', 'gesagt']);
		for (const [ist, art, form] of [['fenster', 'tor', 'fenster'], ['tor', 'tor', undefined]] as const) {
			await geraet_anpassen('cover.kanal_1', { ist }, NEIN);
			expect([g('cover.kanal_1').art, g('cover.kanal_1').form]).toEqual([art, form]);
		}
		await expect(geraet_anpassen('cover.kanal_1', { ist: 'markise' }, NEIN)).rejects.toThrow('nein');
		const gespeichert = async (id: string) => (await db.select().from(geraet).where(eq(geraet.id, id)))[0];
		// Hus sah es nur am Namen. Hat es jemand bestätigt, bleibt es ein Tor, wenn Home Assistant ihm einen anderen gibt.
		expect(await gespeichert('cover.kanal_1')).toMatchObject({ art: 'tor', angaben: null });
		s.setzen('cover.kanal_1', 'closed', { friendly_name: 'Links' });
		await neu_einlesen();
		expect(g('cover.kanal_1').art).toBe('tor');
		s.setzen('cover.kanal_1', 'closed', { friendly_name: 'Garagentor links' });
		// Sagt Home Assistant dasselbe, steht nichts in der Datenbank.
		await geraet_anpassen('cover.dachfenster', { ist: 'tor' }, NEIN);
		expect([await gespeichert('cover.dachfenster'), g('cover.dachfenster').form]).toMatchObject([{ art: 'tor', angaben: null }, undefined]);
		await geraet_anpassen('cover.dachfenster', { ist: 'fenster' }, NEIN);
		expect([await gespeichert('cover.dachfenster'), g('cover.dachfenster').form]).toMatchObject([{ art: null, angaben: null }, 'fenster']);
	});
	it('fragt auch, wenn das Tor gerade verborgen ist: Sonst zeigte es jemand danach als Rollladen', async () => {
		await geraet_anpassen('cover.kanal_1', { sichtbar: false }, JA);
		await expect(geraet_anpassen('cover.kanal_1', { ist: 'rollladen' }, NEIN)).rejects.toThrow('nein');
		await expect(geraet_anpassen('cover.kanal_1', { ist: 'rollladen', sichtbar: true }, NEIN)).rejects.toThrow('nein');
		await geraet_anpassen('cover.kanal_1', { sichtbar: true }, NEIN);
	});
	it('Sah Hus es nur am Namen oder am Raum, nimmt ein neuer Name den Schutz nicht wieder weg. Das tut nur „Das ist“', async () => {
		await geraet_anpassen('cover.kueche', { name: 'Hoftor Küche' }, NEIN);
		expect(g('cover.kueche').art).toBe('tor');
		await geraet_anpassen('cover.kueche', { name: null }, NEIN);
		expect([g('cover.kueche').art, (await eintrag('cover.kueche')).antrieb]).toMatchObject(['tor', { ist: 'tor', weil: 'frueher' }]);
		await expect(geraet_anpassen('cover.kueche', { ist: 'rollladen' }, NEIN)).rejects.toThrow('nein');
		await geraet_anpassen('cover.kueche', { ist: 'rollladen' }, JA);
		expect(g('cover.kueche').art).toBe('rollladen');
		await geraet_anpassen('cover.kanal_2', { raum: 'bad' }, NEIN);
		expect(g('cover.kanal_2').art).toBe('tor');
		await geraet_anpassen('cover.kanal_2', { raum: null }, NEIN);
		await expect(raum_anpassen('garage', { name: 'Garage unten' }, NEIN)).resolves.toBeUndefined();
		await db.delete(raum);
	});
	it('auch nicht, wenn es in Home Assistant nur anders heißt: bei einem Tor am Relais und bei einem Türöffner', async () => {
		const [tor, oeffner] = ['cover.shelly_3', 'switch.treppenlicht_2'];
		const gemerkt = async () => JSON.parse((await einstellung_lesen('erkannt')) ?? '{}') as Record<string, string>;
		await geraet_anpassen(oeffner, { sichtbar: true }, NEIN);
		expect([g(oeffner).freigabe, (await db.select().from(geraet).where(eq(geraet.id, oeffner)))[0].angaben], 'Bei dem Gerät steht davon nichts').toEqual([true, null]);
		s.setzen(tor, 'closed', { friendly_name: 'Süd' });
		s.setzen(oeffner, 'off', { friendly_name: 'Relais 9' });
		await db.update(geraet).set({ sichtbar: true }).where(eq(geraet.id, oeffner));
		await neu_einlesen();
		s.aufrufe.length = 0;
		expect((await post({ id: 'raum:garten', was: 'pos', wert: 100 }, kind)).status).toBe(200);
		expect([(await api({ id: oeffner, was: 'an' })).status, (await post({ id: tor, was: 'auf' }, kind)).status, (await post({ id: 'scene.heimkommen', was: 'an' }, kind)).status]).toEqual([403, 400, 400]);
		expect(ging()).toEqual([]);
		expect([await eintrag(oeffner), (await eintrag(tor)).antrieb]).toMatchObject([{ freigabe: true, vermutet: true, frueher: true }, { ist: 'tor', weil: 'frueher' }]);
		// Es übersteht auch einen Neustart von Hus.
		expect(await gemerkt()).toMatchObject({ [tor]: 'tor:shutter', [oeffner]: 'schalter:' });
		await geraet_anpassen(oeffner, { freigabe: false }, JA);
		expect([(await api({ id: oeffner, was: 'an' })).status, (await gemerkt())[oeffner]]).toEqual([200, undefined]);
		s.setzen(tor, 'closed', { friendly_name: 'Garagentür' });
		s.setzen(oeffner, 'off', { friendly_name: 'Haustür öffnen' });
		await neu_einlesen();
		await geraet_anpassen(oeffner, { freigabe: true }, NEIN);
	});
	it('Wird aus einem Rollladen eine Markise, vergisst er die Tür davor, und aus einem Fenster mit Antrieb ein Tor, dass es offen stehen darf', async () => {
		const angaben = async (id: string) => (await db.select().from(geraet).where(eq(geraet.id, id)))[0]?.angaben ?? null;
		await geraet_anpassen('cover.kueche', { tuer: 'binary_sensor.knx_4' }, NEIN);
		await expect(geraet_anpassen('cover.kueche', { ist: 'markise' }, NEIN)).rejects.toThrow('nein');
		expect(g('cover.kueche').tuer).toBe('binary_sensor.knx_4');
		await geraet_anpassen('cover.kueche', { ist: 'markise' }, JA);
		expect([await angaben('cover.kueche'), g('cover.kueche').kontakt]).toEqual([null, undefined]);
		await geraet_anpassen('cover.kueche', { ist: 'rollladen' }, NEIN);
		expect((await eintrag('cover.dachfenster')).nur_weg).toBe(false);
		await geraet_anpassen('cover.dachfenster', { nur_weg: true }, NEIN);
		expect(g('cover.dachfenster').nur_weg).toBe(true);
		await geraet_anpassen('cover.dachfenster', { ist: 'tor' }, NEIN);
		expect([await angaben('cover.dachfenster'), g('cover.dachfenster').nur_weg]).toEqual([null, undefined]);
		await geraet_anpassen('cover.dachfenster', { ist: 'fenster' }, NEIN);
	});
	it('Einen Rollladen, den Hus ohnehin für einen hält, merkt es sich nicht: Heißt er morgen „Garagentor“, soll das noch gelten', async () => {
		s.dazu('cover.kanal_9', 'closed', { friendly_name: 'Kanal 9', current_position: 0 }, 'kueche');
		await neu_einlesen();
		// Den einen nennt Home Assistant so, beim anderen nimmt Hus es nur an.
		for (const id of ['cover.funk', 'cover.kanal_9']) {
			await geraet_anpassen(id, { ist: 'tor' }, NEIN);
			await geraet_anpassen(id, { ist: 'rollladen' }, JA);
			expect([(await db.select().from(geraet).where(eq(geraet.id, id)))[0].art, g(id).art], id).toEqual([null, 'rollladen']);
		}
		s.entfernen('cover.kanal_9');
		await neu_einlesen();
	});
	it('An einer Szene steht, welcher Schalter darin sie nach Face ID fragen lässt', async () => {
		expect(await eintrag('scene.heimkommen')).toMatchObject({ freigabe: false, darin: { id: 'switch.treppenlicht_2', name: 'Haustür öffnen', raum: 'flur' } });
		expect(gibt_einlass('scene.heimkommen')).toBe(true);
	});
	it('Was kein Antrieb ist, wird auch keiner', async () => {
		await expect(geraet_anpassen('light.sofa', { ist: 'tor' }, JA)).rejects.toThrow('kein Antrieb');
		const r = await rufen('POST', '/einstellungen/geraete', { aktion: 'geraet', cookies: { hus_sitzung: erwachsen }, felder: { id: 'cover.kanal_1', ist: 'schalter' } });
		expect(JSON.stringify(r.daten)).toContain('versteht Hus nicht');
	});
	it('Ein Kontakt ohne Klasse lässt sich zeigen und bleibt es, auch wenn er sich einmal nicht meldet', async () => {
		expect(await eintrag('binary_sensor.knx_4')).toMatchObject({ sichtbar: false, ohne_klasse: 'fenster', innen: false });
		expect((await auswahl(false)).tueren.some((t) => t.id === 'binary_sensor.knx_4')).toBe(true);
		for (const id of ['binary_sensor.knx_4', 'sensor.griff']) await geraet_anpassen(id, { sichtbar: true }, NEIN);
		await bis(() => g('binary_sensor.knx_4').stand === 'offen' && g('sensor.griff').stand === 'gekippt');
		s.setzen('sensor.griff', 'unavailable');
		await neu_einlesen();
		expect([g('sensor.griff').weg, haus_json(haus()).stumm.some((x) => x.id === 'sensor.griff')]).toEqual([true, true]);
		await expect(geraet_anpassen('binary_sensor.knx_4', { sichtbar: false }, NEIN)).rejects.toThrow('nein');
	});
	it('Das Schloss gibt seine Tür nur mit Nachfrage her, wenn sonst niemand sie kennt', async () => {
		expect((await eintrag('lock.nuki')).tuer).toBe('binary_sensor.nuki');
		// Solange das Schloss sie noch kennt, darf der Kontakt selbst verschwinden.
		await geraet_anpassen('binary_sensor.nuki', { sichtbar: false }, NEIN);
		s.setzen('binary_sensor.nuki', 'on');
		await bis(() => haus_json(haus()).offen.some((x) => x.id === 'tuer:nuki'));
		await expect(geraet_anpassen('lock.nuki', { tuer: null }, NEIN)).rejects.toThrow('nein');
		await geraet_anpassen('lock.nuki', { tuer: null }, JA);
		expect([g('lock.nuki').tuer, (await eintrag('lock.nuki')).tuer]).toEqual([undefined, null]);
		await geraet_anpassen('lock.nuki', { tuer: 'binary_sensor.nuki' }, NEIN);
		await geraet_anpassen('binary_sensor.nuki', { sichtbar: true }, NEIN);
	});
	it('„Innentür“ einmal verneint, fragt Hus nicht wieder', async () => {
		const x = async () => (await eintrag('binary_sensor.badtuer')).wohl_innen;
		expect(await x()).toBe(true);
		await geraet_anpassen('binary_sensor.badtuer', { innen: false }, NEIN);
		expect([await x(), g('binary_sensor.badtuer').innen]).toEqual([undefined, undefined]);
	});
	it('In der Datei geht dasselbe', async () => {
		await einrichtung_laden(JSON.stringify({ geraete: { 'cover.rollladen_1': { angaben: { tuer: false } }, 'binary_sensor.badtuer': { angaben: { meldetage: 0 } }, 'cover.kueche': { art: 'markise' }, 'lock.nuki': { angaben: { tuer: false } }, 'switch.oeffner': { sichtbar: true, art: 'schalter', angaben: { freigabe: false } } } }));
		expect((await eintrag('cover.rollladen_1')).tuer).toBe(false);
		expect((await eintrag('binary_sensor.badtuer')).meldetage).toBe(0);
		expect((await einrichtung_ausgeben()).geraete).toMatchObject({ 'binary_sensor.badtuer': { angaben: { meldetage: 0 } }, 'cover.rollladen_1': { angaben: { tuer: false } } });
		for (const [id, meldetage] of [['light.sofa', 3], ['binary_sensor.badtuer', 2]] as const) {
			await expect(einrichtung_laden(JSON.stringify({ geraete: { [id]: { angaben: { meldetage } } } }))).rejects.toThrow('meldetage');
		}
		expect([g('cover.kueche').art, g('lock.nuki').tuer, g('switch.oeffner').freigabe]).toEqual(['markise', undefined, undefined]);
		for (const [d, satz] of [[{ 'light.sofa': { art: 'markise' } }, 'keine Markise'], [{ 'light.sofa': { angaben: { tuer: false } } }, 'nur bei Schlössern'], [{ 'cover.kueche': { art: 'markise', angaben: { tuer: 'binary_sensor.knx_4' } } }, 'gibt es bei einer Markise nicht']] as const) await expect(einrichtung_laden(JSON.stringify({ geraete: d })), satz).rejects.toThrow(satz);
	});
});

describe('Einstellungen für Tor und Sonnenschutz', () => {
	const tor = 'cover.hoftor';
	const kontakt = 'binary_sensor.hofkontakt';
	it('übernimmt den Kontakt live, behält den Schutz des Funkantriebs und schickt kein Schließen an ein geschlossenes Tor', async () => {
		s.dazu(kontakt, 'on', { friendly_name: 'Hofkontakt', device_class: 'door' }, 'garage');
		await neu_einlesen();
		const nein = async () => { throw new Error('Bestätigung fehlt'); };
		try {
			await expect(geraet_anpassen(tor, { torkontakt: kontakt }, nein)).rejects.toThrow('Bestätigung fehlt');
			await geraet_anpassen(tor, { torkontakt: kontakt }, async () => {});
			expect(g(tor).stand).toBe('offen');
			expect((await einrichtung_ausgeben()).geraete[tor].angaben).toMatchObject({ torkontakt: kontakt });
			expect((await api({ id: tor, was: 'zu' })).status).toBe(403);
			expect((await post({ id: tor, was: 'zu' }, kind)).status).toBe(400);
			const geplant = planen(haus(), 'alles', { id: tor, was: 'zu' });
			s.setzen(kontakt, 'off');
			await bis(() => g(tor).stand === 'zu');
			await ausfuehren(geplant.rufe, 'tor', true);
			expect((await post({ id: tor, was: 'zu' })).daten.fehler).toContain('schon zu');
			expect(ging()).toEqual([]);
			await expect(geraet_anpassen(tor, { torkontakt: null }, nein)).rejects.toThrow('Bestätigung fehlt');
			await geraet_anpassen(tor, { torkontakt: null }, async () => {});
			expect(g(tor).vermutet).toBeTruthy();
		} finally {
			s.entfernen(kontakt);
			await db.delete(geraet).where(eq(geraet.id, tor));
			await neu_einlesen();
		}
	});
	it('behält beim Korrigieren die Tür und kann wieder automatisch erkennen', async () => {
		const id = 'cover.rollladen_1';
		const ja = async () => {};
		const [vorher] = await db.select().from(geraet).where(eq(geraet.id, id));
		try {
			await geraet_anpassen(id, { tuer: 'binary_sensor.garagentuer' }, ja);
			await geraet_anpassen(id, { behang: 'vorhang' }, ja);
			expect(g(id)).toMatchObject({ behang: 'vorhang', tuer: 'binary_sensor.garagentuer' });
			expect((await einrichtung_ausgeben()).geraete[id].angaben).toMatchObject({ behang: 'vorhang' });
			await geraet_anpassen(id, { behang: null }, ja);
			expect(g(id).behang).toBeUndefined();
			expect(g(id).tuer).toBe('binary_sensor.garagentuer');
			await geraet_anpassen(id, { behang: 'plissee' }, ja);
			await geraet_anpassen(id, { ist: 'markise' }, ja);
			expect((await einrichtung_ausgeben()).geraete[id].angaben ?? {}).not.toHaveProperty('behang');
		} finally {
			await db.delete(geraet).where(eq(geraet.id, id));
			if (vorher) await db.insert(geraet).values(vorher);
			await neu_einlesen();
		}
	});
	it('lehnt einen Sonnenschutz am Tor und einen fremden Kontakt ab', async () => {
		await expect(geraet_anpassen(tor, { behang: 'rollo' }, async () => {})).rejects.toThrow();
		await expect(geraet_anpassen(tor, { torkontakt: 'light.flur' }, async () => {})).rejects.toThrow();
	});
	it('liest beide Zuordnungen aus der Einrichtung und verwirft widersprüchliche Angaben', async () => {
		const angaben = { torkontakt: 'binary_sensor.garagentuer' };
		const rollladen = 'cover.rollladen_2';
		const [vorher] = await db.select().from(geraet).where(eq(geraet.id, rollladen));
		try {
			await einrichtung_laden(JSON.stringify({ geraete: { [tor]: { angaben }, [rollladen]: { angaben: { behang: 'jalousie' } } } }));
			expect(g(tor).tuer).toBe(angaben.torkontakt);
			expect(g(rollladen).behang).toBe('jalousie');
			for (const falsch of [{ behang: 'sonne' }, { torkontakt: 'light.sofa' }, { ...angaben, behang: 'rollo' }, { ...angaben, form: 'fenster' }]) {
				await expect(einrichtung_laden(JSON.stringify({ geraete: { [tor]: { angaben: falsch } } }))).rejects.toThrow(/torkontakt|behang/);
			}
		} finally {
			for (const id of [tor, rollladen]) await db.delete(geraet).where(eq(geraet.id, id));
			if (vorher) await db.insert(geraet).values(vorher);
			await neu_einlesen();
		}
	});
});
