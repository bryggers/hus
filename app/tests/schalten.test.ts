import { describe, expect, it } from 'vitest';
import type { Geraet, Haus, Kontakt, Stellung } from '#lib/haus';
import { planen } from '#lib/server/plan';
import { g, h, r } from './hilfe';

const HAUS = h(
	[
		g('light.a', 'licht', { raum: 'wohnen', an: true, hell: 50, dimmbar: true }),
		g('light.b', 'licht', { raum: 'wohnen', an: false, dimmbar: false }),
		g('light.c', 'licht', { raum: 'garage', an: true }),
		g('cover.r1', 'rollladen', { raum: 'wohnen', pos: 100, tuer: 'sensor.t1' }),
		g('cover.r2', 'rollladen', { raum: 'wohnen', pos: 100, tuer: 'sensor.t2' }),
		g('sensor.t1', 'oeffnung', { stand: 'zu', lang: 'Tür 1' }),
		g('sensor.t2', 'oeffnung', { stand: 'offen', lang: 'Tür 2' }),
		g('cover.tor', 'tor', { stand: 'offen', lang: 'Garagentor' }),
		g('lock.s', 'schloss', { zu: false, lang: 'Garagentür', tuer: 'binary_sensor.k' }),
		g('binary_sensor.k', 'oeffnung', { stand: 'zu' }),
		g('climate.b', 'klima', { min: 5, max: 25, schritt: 0.5, soll: 20 }),
		g('input_boolean.kameras', 'schalter', { zweck: 'kameras', lang: 'Kameras' }),
		g('scene.x', 'szene', { weg: false }),
		g('light.stumm', 'licht', { weg: true, lang: 'Stumme' }),
		g('media_player.tv', 'tv', { an: true, apps: ['Netflix'], tippt: true })
	],
	[r('wohnen'), r('garage')]
);
const p = (id: string, was: string, mehr: { wert?: number; text?: string } = {}, rolle: 'alles' | 'kind' = 'alles') => planen(HAUS, rolle, { id, was, ...mehr }, { fern: () => ({ remote: 'remote.tv', eintrag: 'e1' }) });

describe('was geschaltet wird', () => {
	it('Licht an, aus und auf Prozent', () => {
		expect(p('light.a', 'aus').rufe).toEqual([{ domain: 'light', service: 'turn_off', ziel: ['light.a'] }]);
		expect(p('light.a', 'hell', { wert: 30 }).rufe).toEqual([{ domain: 'light', service: 'turn_on', daten: { brightness_pct: 30 }, ziel: ['light.a'] }]);
		expect(p('light.a', 'hell', { wert: 0 }).rufe[0].service).toBe('turn_off');
	});
	it('ein ganzer Raum', () => {
		expect(p('raum:wohnen', 'licht_aus').rufe).toEqual([{ domain: 'light', service: 'turn_off', ziel: ['light.a'] }]);
		expect(p('haus', 'licht_aus').rufe[0].ziel).toEqual(['light.a', 'light.c']);
		expect(p('raum:wohnen', 'licht_an').rufe[0].ziel).toEqual(['light.a', 'light.b']);
	});
	it('„Rückgängig“ macht nur Lampen an, die Hus zeigt und die sich melden, je Helligkeit ein Aufruf, und nie etwas anderes', () => {
		const lampe = (id: string, brightness?: number) => ({ id, wieder: [{ ziel: [id], brightness }] });
		const zurueck = (...l: ReturnType<typeof lampe>[]) => planen(HAUS, 'kind', { id: 'haus', was: 'licht_zurueck', wert: 1 }, { gemerkt: l });
		const andere = ['light.stumm', 'light.fremd', 'cover.tor', 'cover.r1', 'lock.s', 'input_boolean.kameras', 'scene.x', 'toString'].map((id) => lampe(id, 128));
		expect(zurueck(...andere, lampe('light.a', 128), lampe('light.b'), lampe('light.c', 128))).toEqual({
			rufe: [{ domain: 'light', service: 'turn_on', daten: { brightness: 128 }, ziel: ['light.a', 'light.c'] }, { domain: 'light', service: 'turn_on', ziel: ['light.b'] }],
			freigabe: false,
			an: ['light.a', 'light.b', 'light.c']
		});
		for (const l of [andere, []]) expect(() => zurueck(...l)).toThrow('nicht mehr zurückholen');
	});
	it('mehrere Lampen auf einmal, je Wert ein Aufruf, und nur solche, die Hus zeigt und die sich melden', () => {
		const haus = h([...Object.values(HAUS.geraete), g('light.d', 'licht', { raum: 'garage', an: true, hell: 20, dimmbar: true })], HAUS.raeume);
		const ecke = (was: string, mehr: object, rolle: 'alles' | 'kind' = 'kind', ohne = (_: string) => false) => planen(haus, rolle, { id: 'ecke:wohnen/Sofa', was, ...mehr }, { ohne }).rufe;
		expect(ecke('hell', { werte: { 'light.a': 30, 'light.b': 40, 'light.c': 0, 'light.d': 30, 'light.stumm': 30 } })).toEqual([
			{ domain: 'light', service: 'turn_on', daten: { brightness_pct: 30 }, ziel: ['light.a', 'light.d'] },
			{ domain: 'light', service: 'turn_on', ziel: ['light.b'] },
			{ domain: 'light', service: 'turn_off', ziel: ['light.c'] }
		]);
		expect(ecke('hell', { werte: { 'light.a': true, 'light.b': true, 'light.d': 30 } }), '`true`: nur an, so hell wie zuletzt').toEqual([
			{ domain: 'light', service: 'turn_on', ziel: ['light.a', 'light.b'] },
			{ domain: 'light', service: 'turn_on', daten: { brightness_pct: 30 }, ziel: ['light.d'] }
		]);
		expect(ecke('aus', { ziele: ['light.a', 'light.a', 'light.c'] })).toEqual([{ domain: 'light', service: 'turn_off', ziel: ['light.a', 'light.c'] }]);
		expect(ecke('an', { ziele: ['light.a', 'light.b'] })).toEqual([{ domain: 'light', service: 'turn_on', ziel: ['light.a', 'light.b'] }]);
		expect(ecke('an', { ziele: ['light.a', 'light.b'] }, 'alles', (id) => id === 'light.a'), 'Für die eine gilt schon etwas Neueres').toEqual([{ domain: 'light', service: 'turn_on', ziel: ['light.b'] }]);
		// Was keine Lampe ist, geht so nie hinaus, egal, was in der Anfrage steht.
		const fremd = ['cover.tor', 'lock.s', 'scene.x', 'input_boolean.kameras', 'light.fremd', 'toString', '__proto__'];
		for (const was of ['an', 'aus', 'auf', 'zu', 'hell', 'weiss', 'farbe']) expect(() => ecke(was, { ziele: fremd, wert: 5 }, 'alles'), was).toThrow('kennt Hus nicht');
		expect(ecke('aus', { ziele: [...fremd, 'light.a'] })).toEqual([{ domain: 'light', service: 'turn_off', ziel: ['light.a'] }]);
		for (const [was, mehr, satz] of [['hell', { ziele: ['light.a'] }, 'Prozent'], ['hell', { werte: { 'light.a': NaN } }, 'Prozent'], ['auf', { ziele: ['light.a'] }, 'geht bei diesen Lampen nicht'], ['farbe', { ziele: ['light.a'], wert: 10 }, 'geht bei diesen Lampen nicht'], ['an', {}, 'kennt Hus nicht'], ['an', { ziele: ['light.stumm'] }, 'Stumme meldet sich']] as const) expect(() => ecke(was, mehr), satz).toThrow(satz);
		expect(() => planen(haus, 'anzeige', { id: 'ecke:wohnen/Sofa', was: 'aus', ziele: ['light.a'] })).toThrow('Ein Bildschirm schaltet nichts');
	});
	it('Weißton und Farbe, nur wo die Lampe es kann, und nie weiter, als sie geht', () => {
		const bunt = g('light.bunt', 'licht', { an: true, dimmbar: true, farbig: true, weiss: [2200, 6500], lang: 'Leselampe' });
		const weiss = g('light.weiss', 'licht', { an: true, dimmbar: true, weiss: [2700, 5000] });
		const haus = h([bunt, weiss, g('light.a', 'licht', { an: true, dimmbar: true })]);
		const plan = (id: string, was: string, wert?: number, ziele?: string[]) => planen(haus, 'kind', { id, was, wert, ziele }).rufe;
		expect(plan('light.bunt', 'farbe', 275.4)).toEqual([{ domain: 'light', service: 'turn_on', daten: { hs_color: [275, 100] }, ziel: ['light.bunt'] }]);
		expect(plan('light.bunt', 'farbe', 360)[0].daten).toEqual({ hs_color: [0, 100] });
		expect(plan('light.bunt', 'weiss', 2000)[0].daten).toEqual({ color_temp_kelvin: 2200 });
		expect(plan('regler:x/y', 'weiss', 2000, ['light.bunt', 'light.weiss', 'light.a'])).toEqual([
			{ domain: 'light', service: 'turn_on', daten: { color_temp_kelvin: 2200 }, ziel: ['light.bunt'] },
			{ domain: 'light', service: 'turn_on', daten: { color_temp_kelvin: 2700 }, ziel: ['light.weiss'] }
		]);
		expect(plan('regler:x/y', 'farbe', 10, ['light.bunt', 'light.weiss'])[0].ziel).toEqual(['light.bunt']);
		expect(planen(haus, 'kind', { id: 'regler:x/y', was: 'farbe', wert: 10, ziele: ['light.bunt', 'light.weiss'] }, { ohne: (id) => id === 'light.bunt' }).rufe, 'Gilt für die einzige bunte schon etwas Neueres, ist nichts zu tun').toEqual([]);
		for (const [id, was, wert, satz] of [['light.weiss', 'farbe', 10, 'geht bei'], ['light.a', 'weiss', 3000, 'geht bei'], ['light.bunt', 'farbe', 400, 'Welche Farbe'], ['light.bunt', 'weiss', undefined, 'Welcher Weißton'], ['light.bunt', 'farbe', Infinity, 'Welche Farbe']] as const) expect(() => plan(id, was, wert), `${id} ${was}`).toThrow(satz);
	});
	it('„Licht aus“ im Raum mit Zielen macht nur die aus', () => {
		const haus = h([g('light.a', 'licht', { raum: 'ida', an: true }), g('light.nacht', 'licht', { raum: 'ida', an: true, symbol: 'mond' }), g('light.fern', 'licht', { raum: 'bad', an: true })], [r('ida')]);
		expect(planen(haus, 'kind', { id: 'raum:ida', was: 'licht_aus', ziele: ['light.a', 'light.fern'] }).rufe).toEqual([{ domain: 'light', service: 'turn_off', ziel: ['light.a'] }]);
	});
	it('Heizung in ihren Schritten und Grenzen', () => {
		expect(p('climate.b', 'soll', { wert: 21.3 }).rufe[0].daten).toEqual({ temperature: 21.5 });
		expect(p('climate.b', 'soll', { wert: 99 }).rufe[0].daten).toEqual({ temperature: 25 });
	});
	it('Tasten, Apps und Text am Apple TV', () => {
		expect(p('media_player.tv', 'taste', { text: 'hoch' }).rufe).toEqual([{ domain: 'remote', service: 'send_command', daten: { command: ['up'], delay_secs: 0 }, ziel: ['remote.tv'] }]);
		expect(p('media_player.tv', 'taste', { text: 'ok_lang' }).rufe[0].daten).toMatchObject({ command: ['select'], hold_secs: 1 });
		expect(p('media_player.tv', 'app', { text: 'Netflix' }).rufe[0].service).toBe('select_source');
		expect(p('media_player.tv', 'text', { text: 'krimi' }).rufe).toEqual([{ domain: 'apple_tv', service: 'set_keyboard_text', daten: { config_entry_id: 'e1', text: 'krimi' }, ziel: [] }]);
		expect(p('media_player.tv', 'text', { text: '' }).rufe[0].service).toBe('clear_keyboard_text');
	});
});

describe('was nicht geht', () => {
	it('unbekannte Geräte, Räume und Handgriffe', () => {
		expect(() => p('light.fremd', 'an')).toThrow('kennt Hus nicht');
		// So heißt auch, was jedes Objekt von Haus aus hat.
		for (const id of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) expect(() => p(id, 'an'), id).toThrow('kennt Hus nicht');
		expect(() => p('raum:nirgends', 'licht_aus')).toThrow('gibt es nicht');
		expect(() => p('light.a', 'explodieren')).toThrow('geht bei');
		expect(() => p('light.b', 'hell', { wert: 30 })).toThrow('geht bei');
		expect(() => p('light.a', 'hell')).toThrow('Prozent');
		expect(() => p('media_player.tv', 'taste', { text: 'delete_everything' })).toThrow('geht bei');
		expect(() => p('media_player.tv', 'taste', { text: 'constructor' })).toThrow('geht bei');
		expect(() => p('media_player.tv', 'app', { text: 'Unbekannt' })).toThrow('geht bei');
	});
	it('wer sich nicht meldet', () => expect(() => p('light.stumm', 'an')).toThrow('meldet sich gerade nicht'));
	it('Kinder an Schloss, Tor, Heizung, Kameras und Fernseher', () => {
		for (const [id, was] of [['lock.s', 'ab'], ['cover.tor', 'zu'], ['climate.b', 'soll'], ['input_boolean.kameras', 'aus'], ['media_player.tv', 'aus']]) expect(() => p(id, was, { wert: 20 }, 'kind')).toThrow('Erwachsenen');
		expect(p('light.a', 'an', {}, 'kind').rufe).toHaveLength(1);
		expect(p('cover.r1', 'pos', { wert: 0 }, 'kind').rufe).toHaveLength(1);
	});
});

describe('Rollläden und offene Türen', () => {
	it('vor einer offenen Tür geht keiner herunter, herauf schon', () => {
		expect(() => p('cover.r2', 'pos', { wert: 30 })).toThrow('Tür 2 steht offen');
		expect(p('cover.r2', 'pos', { wert: 100 }).rufe[0].service).toBe('open_cover');
	});
	it('die anderen fahren trotzdem, und Hus sagt, welcher nicht', () => {
		const v = p('raum:wohnen', 'pos', { wert: 0 });
		expect(v.rufe.map((x) => x.ziel[0])).toEqual(['cover.r1']);
		expect(v.hinweis).toContain('cover.r2 bleibt oben');
	});
});

describe('Schloss und Tor', () => {
	it('Öffnen verlangt eine Freigabe, Schließen nicht', () => {
		expect(p('lock.s', 'auf').freigabe).toBe(true);
		expect(p('cover.tor', 'auf').freigabe).toBe(true);
		expect(p('lock.s', 'ab').freigabe).toBe(false);
		expect(p('cover.tor', 'zu').freigabe).toBe(false);
	});
	it('„Zu“ und „Stopp“ gehen nur an Antriebe, die offen sind, „Auf“ an das Tor', () => {
		const [zu, offen, stumm] = (['zu', 'offen', 'stumm'] as const).map((stand) => ({ id: `cover.${stand}`, name: `Tor ${stand}`, stand }));
		const tor = (was: string, ...ziele: (typeof zu | typeof offen | typeof stumm)[]) => planen(HAUS, 'alles', { id: 'cover.tor', was }, { antriebe: () => ziele });
		for (const was of ['zu', 'stopp']) {
			expect(() => tor(was, zu), was).toThrow('Garagentor ist schon zu');
			expect(() => tor(was, zu, stumm), was).toThrow('Tor stumm meldet sich nicht');
		}
		expect([tor('zu', zu, offen), tor('stopp', zu, offen), tor('auf')].map((x) => x.rufe[0])).toMatchObject([{ service: 'close_cover', ziel: ['cover.offen'] }, { service: 'stop_cover', ziel: ['cover.offen'] }, { service: 'open_cover', ziel: ['cover.tor'] }]);
		expect(tor('stopp', offen, { ...offen, id: 'cover.zweites' }).rufe.map((x) => x.ziel), 'Jeder für sich: Scheitert es bei einem, hält der andere trotzdem an').toEqual([['cover.offen'], ['cover.zweites']]);
		expect(['zu', 'stopp', 'auf'].map((was) => tor(was, offen).rufe.every((x) => x.tor)), 'Dass es um ein Tor geht, sagt der Auftrag').toEqual([true, true, true]);
		expect(tor('zu', zu, offen).hinweis).toBeUndefined();
		expect(tor('zu', offen, stumm)).toMatchObject({ rufe: [{ ziel: ['cover.offen'] }], hinweis: 'Tor stumm meldet sich nicht.', ausgelassen: [{ id: 'cover.stumm', name: 'Tor stumm', grund: 'stumm' }] });
	});
	it('ohne Gruppe zählt, was das Tor selbst sagt', () => {
		const mit = (werte: Partial<Geraet>): Haus => ({ ...HAUS, geraete: { ...HAUS.geraete, 'cover.tor': { ...HAUS.geraete['cover.tor'], ...werte } } });
		expect(() => planen(mit({ stand: 'zu', faehrt: null }), 'alles', { id: 'cover.tor', was: 'stopp' })).toThrow('ist schon zu');
		expect(planen(mit({ stand: 'zu', faehrt: 'auf' }), 'alles', { id: 'cover.tor', was: 'stopp' }).rufe[0].service).toBe('stop_cover');
	});
	it('was auf „nur mit Face ID“ steht, fragt in beide Richtungen und steht im Protokoll', () => {
		const h2: Haus = { ...HAUS, geraete: { ...HAUS.geraete, 'switch.oeffner': g('switch.oeffner', 'schalter', { lang: 'Türöffner', freigabe: true }), 'script.auf': g('script.auf', 'szene', { lang: 'Tür auf', freigabe: true }) } };
		const plan = (id: string, was: string, rolle: 'alles' | 'kind' = 'alles') => planen(h2, rolle, { id, was });
		expect(plan('switch.oeffner', 'an')).toMatchObject({ freigabe: true, protokoll: { art: 'eingeschaltet', text: 'Türöffner eingeschaltet' } });
		expect(plan('switch.oeffner', 'aus').freigabe).toBe(true);
		expect(plan('script.auf', 'an')).toMatchObject({ freigabe: true, protokoll: { art: 'ablauf', text: 'Tür auf gestartet' } });
		expect(() => plan('script.auf', 'an', 'kind')).toThrow('nur die Erwachsenen');
	});
	it('beides kommt ins Protokoll', () => {
		// Auf oder zu ist es erst, wenn es das selbst sagt. Bis dahin steht da, was jemand wollte.
		expect(p('lock.s', 'auf').protokoll).toEqual({ art: 'aufgeschlossen', text: 'Garagentür aufgeschlossen', bis_dahin: 'Garagentür: Aufschließen angefordert' });
		expect(p('cover.tor', 'auf').protokoll).toEqual({ art: 'geoeffnet', text: 'Garagentor geöffnet', bis_dahin: 'Garagentor: Öffnen angefordert' });
		expect(p('cover.tor', 'zu').protokoll).toEqual({ art: 'geschlossen', text: 'Garagentor geschlossen', bis_dahin: 'Garagentor: Schließen angefordert' });
		expect(p('lock.s', 'ab').protokoll).toEqual({ art: 'abgeschlossen', text: 'Garagentür abgeschlossen', bis_dahin: 'Garagentür: Abschließen angefordert' });
	});
	it('ist die Tür nicht zu oder weiß es niemand, schließt nichts ab', () => {
		const ab = (kontakt: Partial<Kontakt>) => () => planen({ ...HAUS, geraete: { ...HAUS.geraete, 'lock.s': { ...HAUS.geraete['lock.s'], kontakt: { name: 'Garagentür', stand: 'zu', seit: 0, ...kontakt } } } }, 'alles', { id: 'lock.s', was: 'ab' });
		expect(ab({})().rufe).toHaveLength(1);
		expect(ab({ stand: 'offen' })).toThrow('steht noch offen');
		expect(ab({ stand: 'gekippt' })).toThrow('ist noch gekippt');
		expect(ab({ stand: 'zu', fehlt: 'Türflügel' })).toThrow('Hus schließt nicht ab, denn der Kontakt „Türflügel“ meldet sich nicht.');
	});
});

describe('Rollläden für den ganzen Raum', () => {
	const laeden = h([1, 2, 3].map((n) => g(`cover.r${n}`, 'rollladen', { raum: 'x', pos: 100, name: `Rollladen ${n}`, faehrt: n === 3 ? 'zu' : null })), [{ id: 'x', name: 'X', etage: 'eg', rang: 1, gross: false, temperatur: null, feuchte: null }]);
	it('fahren nur die, um die es beim Tippen ging. Ein Programm meint alle', () => {
		const zu = (ziele?: string[]) => planen(laeden, 'alles', { id: 'raum:x', was: 'pos', wert: 0, ziele }).rufe.flatMap((r) => r.ziel);
		expect([zu(['cover.r1', 'cover.r3', 'cover.woanders']), zu([]), zu()]).toEqual([['cover.r1', 'cover.r3'], [], ['cover.r1', 'cover.r2', 'cover.r3']]);
	});
	it('hält „Stopp“ jeden für sich an. Wer davon wirklich fahren könnte, entscheidet sich erst beim Schicken (tests/verspaetet.test.ts)', () => {
		expect(planen(laeden, 'kind', { id: 'raum:x', was: 'stopp' }).rufe).toEqual([1, 2, 3].map((n) => ({ domain: 'cover', service: 'stop_cover', ziel: [`cover.r${n}`] })));
	});
	it('fährt einer weiter, weil dieselbe Seite ihn danach losschickte, steht das da', () => {
		const v = planen(laeden, 'kind', { id: 'raum:x', was: 'stopp' }, { ohne: (id) => id === 'cover.r3' });
		expect([v.rufe.length, v.hinweis]).toEqual([2, 'Rollladen 3 fährt weiter, dafür gilt etwas Neueres.']);
	});
	it('lässt beide Rollläden an derselben Tür aus und zählt die Tür nur einmal', () => {
		const beide = [1, 2].map((n) => g(`cover.r${n}`, 'rollladen', { raum: 'x', pos: 100, tuer: 'binary_sensor.t', kontakt: { name: 'Terrassentür', stand: 'offen', seit: 0 } }));
		const plan = planen(h(beide, [r('x')]), 'alles', { id: 'raum:x', was: 'pos', wert: 0 });
		expect(plan.ausgelassen).toHaveLength(2);
		expect(plan.hinweis).toBe('2 Rollläden bleiben oben, die Tür steht offen.');
	});
	it('sagt, warum beim „Alle zu“ einer oben bleibt, und verspricht nicht, dass einer steht, der noch von vorhin fährt', () => {
		const zu = (...tueren: ([Stellung | null, boolean?] | undefined)[]) => {
			const l = tueren.map((t, i) => g(`cover.r${i + 1}`, 'rollladen', { raum: 'x', pos: 100, name: `Rollladen ${i + 1}`, faehrt: t?.[1] ? 'zu' : null, ...(t ? { tuer: `b${i}`, kontakt: { name: `Tür ${i + 1}`, stand: t[0], seit: 0 } } : {}) }));
			return planen(h(l, [r('x')]), 'alles', { id: 'raum:x', was: 'pos', wert: 0 }).hinweis;
		};
		expect([zu(undefined, ['zu']), zu(['offen']), zu(['offen', true]), zu([null]), zu(['offen'], ['offen']), zu(['offen'], [null]), zu([null], [null])]).toEqual([
			undefined,
			'Rollladen 1 bleibt oben, die Tür steht offen.',
			'Rollladen 1 fährt nicht mit, die Tür steht offen.',
			'Rollladen 1 bleibt oben, Tür 1 meldet sich nicht.',
			'2 Rollläden bleiben oben, die Türen stehen offen.',
			'2 Rollläden bleiben oben, eine Tür steht offen, Tür 2 meldet sich nicht.',
			'2 Rollläden bleiben oben, Tür 1 und Tür 2 melden sich nicht.'
		]);
	});
});
