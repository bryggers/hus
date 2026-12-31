import { describe, expect, it } from 'vitest';
import { ablesen, bauplan, deuten, erkennen, kern, kurzname, zuhoeren, type Def, type HaZustand, type Register } from '#lib/server/ha/modell';
import type { GeraetAbweichung } from '#lib/server/db/schema';

const z = (state: string, attributes: Record<string, unknown> = {}): HaZustand => ({ state, attributes, seit: 100 });
const OHNE = { geraete: new Map(), raeume: new Map() };

function haus(zustaende: Record<string, HaZustand>, entities: Partial<Register['entities'][number]>[] = [], mehr: Partial<Register> = {}) {
	const register: Register = {
		bereiche: [{ area_id: 'bad', name: 'Bad', floor_id: 'og' }, { area_id: 'garage', name: 'Garage', floor_id: null }],
		etagen: [{ floor_id: 'eg', name: 'Unten', level: 0 }, { floor_id: 'og', name: 'Oben', level: 1 }],
		geraete: [],
		entities: entities.map((e) => ({ entity_id: '', ...e })),
		...mehr
	};
	return { register, zustaende: new Map(Object.entries(zustaende)) };
}
const plan = (h: ReturnType<typeof haus>, a: Parameters<typeof bauplan>[2] = OHNE) => bauplan(h.register, h.zustaende, a);

describe('Eine Gruppe aus zwei Toren', () => {
	const d = { id: 'cover.beide', art: 'tor', name: 'Tore', lang: 'Tore', raum: null, symbol: 'tor-zu', rang: 1 } as Def;
	/** `null`: Die Gruppe nennt es, aber in Home Assistant gibt es das gerade nicht. */
	const lese = (beide: string, links: string, rechts: string | null) => {
		const x = ablesen(d, new Map([['cover.beide', z(beide, { entity_id: ['cover.links', 'cover.rechts'] })], ['cover.links', { ...z(links, { friendly_name: 'Links' }), seit: 200 }], ...(rechts ? [['cover.rechts', { ...z(rechts, { friendly_name: 'Rechts' }), seit: 300 }] as const] : [])]));
		return [x.stand, x.faehrt, x.weg, x.fehlt ?? x.seit];
	};
	it('ist erst zu, wenn beide es sagen. Was die Gruppe sagt, kommt später oder gar nicht', () => {
		for (const gruppe of ['closed', 'open', 'closing', 'unavailable']) {
			expect(lese(gruppe, 'closed', 'closed'), gruppe).toEqual(['zu', null, false, 300]);
			expect(lese(gruppe, 'opening', 'closed'), gruppe).toEqual(['offen', 'auf', false, 200]);
			expect(lese(gruppe, 'open', 'closed'), gruppe).toEqual(['offen', null, false, 200]);
			expect(lese(gruppe, 'closing', 'open'), gruppe).toEqual(['offen', 'zu', false, 300]);
			expect(lese(gruppe, 'opening', 'closing'), 'Anhalten muss gehen').toEqual(['offen', 'auf', false, 300]);
		}
	});
	it('schweigt eins oder fehlt es ganz, weiß niemand, ob sie zu ist: Vielleicht stand es eben noch offen. Hus nennt es beim Namen', () => {
		expect([lese('closed', 'closed', 'unavailable'), lese('closed', 'closed', null)]).toEqual([[null, null, true, ['Rechts']], [null, null, true, ['cover.rechts']]]);
		expect(lese('closed', 'open', 'unavailable'), 'Eins ist offen, das weiß Hus').toEqual(['offen', null, false, 200]);
		expect(lese('closed', 'opening', null)).toEqual(['offen', 'auf', false, 200]);
	});
	it('nur für das, das schweigt, gilt, was die Gruppe sagt', () => {
		expect([lese('open', 'closed', 'unavailable'), lese('closing', 'closed', null)]).toEqual([['offen', null, false, 100], ['offen', 'zu', false, 100]]);
	});
	it('meldet sich gar keins, steht auch keins einzeln da', () => {
		expect([lese('unavailable', 'unavailable', 'unavailable'), lese('unavailable', 'unknown', null)]).toEqual([[null, null, true, 100], [null, null, true, 100]]);
	});
});

describe('Was die Kontakte an einer Tür zusammen sagen', () => {
	/** `griff`: Was am selben Gerät hängt, das Erste ist die eingetragene Tür. */
	const lies = (griff: string[], l: Record<string, HaZustand>) => {
		const doppelt = (id: string) => (griff.includes(id) ? griff.filter((x) => x !== id) : []);
		return ablesen({ id: 'lock.s', art: 'schloss', name: 's', lang: 'Haustür', raum: null, symbol: '', rang: 1, kontakte: { id: griff[0], doppelt, name: 'Haustür' } }, new Map(Object.entries({ 'lock.s': z('locked'), ...l }))).kontakt;
	};
	const [ZU, OFFEN] = [{ ...z('off'), seit: 5 }, { ...z('on'), seit: 9 }];
	it('einer genügt für „offen“, für „zu“ braucht es alle', () => {
		expect(lies(['b.a'], { 'b.a': ZU })).toEqual({ name: 'Haustür', stand: 'zu', seit: 5 });
		expect(lies(['s.a', 'b.a'], { 's.a': z('unavailable', { friendly_name: 'Griff' }), 'b.a': OFFEN })).toEqual({ name: 'Haustür', stand: 'offen', seit: 9, fehlt: 'Griff' });
		expect(lies(['s.a', 'b.a'], { 's.a': z('tilted'), 'b.a': ZU })).toMatchObject({ stand: 'gekippt' });
	});
	it('ist sie gekippt, sagt der einfache Kontakt am selben Griff „nicht zu“. Offen ist sie deshalb nicht', () => {
		expect(lies(['s.a', 'b.a'], { 's.a': z('tilted'), 'b.a': OFFEN })).toMatchObject({ stand: 'gekippt' });
		expect(lies(['b.g'], { 'b.g': { ...OFFEN, attributes: { entity_id: ['s.a', 'b.b'] } }, 's.a': z('tilted'), 'b.b': ZU }), 'Eine Gruppe auch').toMatchObject({ stand: 'gekippt' });
		// Der Griff ist schon gedreht, die Tür steht aber offen. Und ein zweiter Flügel daneben ist kein gekippter.
		expect(lies(['s.a', 'b.a'], { 's.a': z('closed'), 'b.a': OFFEN })).toMatchObject({ stand: 'offen' });
		expect(lies(['b.g'], { 'b.g': { ...OFFEN, attributes: { entity_id: ['s.a', 'b.b'] } }, 's.a': z('tilted'), 'b.b': OFFEN })).toMatchObject({ stand: 'offen' });
	});
	it('in einer Gruppe auch der, den sie noch „zu“ nennt, und der, den es gerade nicht gibt', () => {
		const gruppe = z('off', { entity_id: ['b.links', 'b.rechts'] });
		expect(lies(['b.g'], { 'b.g': gruppe, 'b.links': ZU, 'b.rechts': OFFEN })).toMatchObject({ stand: 'offen' });
		expect(lies(['b.g'], { 'b.g': gruppe, 'b.links': ZU })).toMatchObject({ stand: 'zu', fehlt: 'b.rechts' });
	});
	it('auch eine Gruppe in der Gruppe zählt für sich, und was sie „an“ nennt, weil darin eins gekippt ist, ist gekippt', () => {
		const [aussen, innen] = [z('off', { entity_id: ['b.innen'] }), (sagt: string) => ({ ...z(sagt, { entity_id: ['s.a'] }), seit: 9 })];
		expect(lies(['b.g'], { 'b.g': aussen, 'b.innen': innen('on'), 's.a': z('closed') })).toMatchObject({ stand: 'offen' });
		expect(lies(['b.g'], { 'b.g': aussen, 'b.innen': innen('on'), 's.a': z('tilted') })).toMatchObject({ stand: 'gekippt' });
		expect(lies(['b.g'], { 'b.g': aussen, 'b.innen': innen('unavailable'), 's.a': z('closed') })).toMatchObject({ stand: 'zu', fehlt: 'b.innen' });
	});
	it('meldet sich keiner, weiß es niemand', () => expect(lies(['b.a'], {})).toEqual({ name: 'Haustür', stand: null, seit: 0, fehlt: 'b.a' }));
	it('ein Griff, der sich doppelt meldet, zählt zweimal. Zwei Kontakte an einem Kasten sind zwei Türen', () => {
		const e = (entity_id: string, device_id: string) => ({ entity_id, device_id, area_id: 'bad' });
		const griff = { options: ['closed', 'tilted', 'open'], friendly_name: 'Griff' };
		const [auf_griff, auf_kontakt] = ['sensor.griff', 'binary_sensor.eins'].map(
			(tuer) => plan(haus({ 'cover.r': z('open'), 'sensor.griff': z('closed', griff), 'binary_sensor.griff': z('off', { device_class: 'window' }), 'binary_sensor.eins': z('off', { device_class: 'door' }), 'binary_sensor.zwei': z('off', { device_class: 'window' }) }, [e('cover.r', 'c'), e('sensor.griff', 'g'), e('binary_sensor.griff', 'g'), e('binary_sensor.eins', 'k'), e('binary_sensor.zwei', 'k')]), { geraete: new Map([['cover.r', { angaben: { tuer } } as GeraetAbweichung]]), raeume: new Map() }).geraete.get('cover.r')!.kontakte!
		).map(({ id, doppelt }) => [id, ...doppelt(id)]);
		expect([auf_griff, auf_kontakt]).toEqual([['sensor.griff', 'binary_sensor.griff'], ['binary_sensor.eins']]);
	});
});

describe('Eine Tür oder ein Fenster steht da, wie es alle Kontakte zusammen sagen', () => {
	const e = (entity_id: string, device_id: string | null = null) => ({ entity_id, device_id, area_id: 'bad' });
	const griff = (state: string) => z(state, { options: ['closed', 'tilted', 'open'], friendly_name: 'Griff' });
	const kontakt = (state: string, mehr: object = {}) => z(state, { device_class: 'window', friendly_name: 'Kontakt', ...mehr });
	const zeigt = (zustaende: Record<string, HaZustand>, ...entities: ReturnType<typeof e>[]) => {
		const h = haus(zustaende, entities);
		return [...plan(h).geraete.values()].map((d) => ablesen(d, h.zustaende)).map(({ id, stand, weg, fehlt }) => [id, weg ? (fehlt ?? 'weg') : stand]);
	};
	const am_griff = (g: string, k: string) => zeigt({ 'sensor.g': griff(g), 'binary_sensor.g': kontakt(k) }, e('sensor.g', 'd'), e('binary_sensor.g', 'd'))[0];
	it.each([
		['closed', 'off', 'zu'],
		['closed', 'on', 'offen'],
		['open', 'off', 'offen'],
		['tilted', 'on', 'gekippt'],
		['tilted', 'off', 'gekippt'],
		// Fällt der eine aus, weiß es der andere.
		['closed', 'unavailable', 'zu'],
		['unavailable', 'off', 'zu'],
		['unavailable', 'on', 'offen'],
		['unavailable', 'unknown', 'weg']
	])('Griff „%s“, Kontakt am selben Gerät „%s“: %s', (g, k, stand) => expect(am_griff(g, k)).toEqual(['sensor.g', stand]));
	it('eine Gruppe ist zu, wenn alles darin zu ist, auch die Gruppen dazwischen. Fehlt eins, steht da, welches', () => {
		const tuer = (aussen: string, innen: string, blatt: string | null) => zeigt({ 'binary_sensor.t': kontakt(aussen, { entity_id: ['binary_sensor.t_innen'] }), 'binary_sensor.t_innen': kontakt(innen, { friendly_name: 'Innen', entity_id: ['binary_sensor.t_innen_1'] }), ...(blatt ? { 'binary_sensor.t_innen_1': kontakt(blatt, { friendly_name: 'Flügel' }) } : {}) }, e('binary_sensor.t'), e('binary_sensor.t_innen'), e('binary_sensor.t_innen_1'))[0];
		expect([tuer('off', 'off', 'off'), tuer('off', 'on', 'off'), tuer('off', 'off', 'on')]).toEqual([['binary_sensor.t', 'zu'], ['binary_sensor.t', 'offen'], ['binary_sensor.t', 'offen']]);
		expect([tuer('off', 'unavailable', 'off'), tuer('off', 'off', 'unavailable'), tuer('off', 'off', null), tuer('unavailable', 'unavailable', 'unavailable')]).toEqual([['binary_sensor.t', ['Innen']], ['binary_sensor.t', ['Flügel']], ['binary_sensor.t', ['binary_sensor.t_innen_1']], ['binary_sensor.t', 'weg']]);
	});
});

describe('erkennen', () => {
	it('kennt die Arten von selbst', () => {
		expect(erkennen('light.x', z('on'))).toBe('licht');
		expect(erkennen('cover.x', z('open', { device_class: 'shutter' }))).toBe('rollladen');
		for (const device_class of ['garage', 'gate', 'door']) expect(erkennen('cover.x', z('open', { device_class }))).toBe('tor');
		expect(erkennen('binary_sensor.x', z('on', { device_class: 'window' }))).toBe('oeffnung');
		expect(erkennen('binary_sensor.x', z('on', { device_class: 'motion' }))).toBeNull();
		expect(erkennen('sensor.x', z('tilted', { options: ['closed', 'tilted', 'open'] }))).toBe('oeffnung');
	});
	it('zeigt Schalter, Skripte und Kalender nur auf Wunsch', () => {
		for (const id of ['switch.x', 'script.x', 'calendar.x', 'input_boolean.x']) expect(erkennen(id, z('off'))).toBeNull();
	});
	it('hält einen Apple TV für einen Fernseher, einen HomePod nicht', () => {
		expect(erkennen('media_player.tv', z('off', { supported_features: 450_487 }), 'apple_tv')).toBe('tv');
		expect(erkennen('media_player.pod', z('idle', { supported_features: 448_439 }), 'apple_tv')).toBeNull();
		expect(erkennen('media_player.pod', z('idle'), 'apple_tv', undefined, 'HomePod mini')).toBe('homepod');
		expect(erkennen('media_player.radio', z('playing'), 'music_assistant', undefined, 'HomePod')).toBeNull();
		expect(erkennen('media_player.box', z('idle', { supported_features: 450_487 }), 'sonos')).toBeNull();
	});
});

it('„Nur melden, wenn alle weg sind“ gilt für Türen und Fenster, für eine Innentür und eine Lampe nicht', () => {
	const w = (id: string, angaben: object) => [id, { id, sichtbar: null, name: null, symbol: null, raum: null, art: null, rang: null, angaben }] as const;
	const tuer = z('on', { device_class: 'door' });
	const p = plan(haus({ 'binary_sensor.a': tuer, 'binary_sensor.b': tuer, 'light.c': z('on') }, [{ entity_id: 'light.c', area_id: 'bad' }]), { ...OHNE, geraete: new Map([w('binary_sensor.a', { nur_weg: true }), w('binary_sensor.b', { nur_weg: true, innen: true }), w('light.c', { nur_weg: true })]) });
	expect(['binary_sensor.a', 'binary_sensor.b', 'light.c'].map((id) => !!p.geraete.get(id)!.nur_weg)).toEqual([true, false, false]);
});

it('eine Szene, die nur eine Automation zwischendurch angelegt hat, kommt erst auf Wunsch: Sie steht nicht im Register', () => {
	const h = haus({ 'scene.abend': z('x', { entity_id: ['light.a'], id: '1' }), 'scene.vor_dem_klingeln': z('x', { entity_id: ['light.a'] }), 'light.a': z('on') }, [{ entity_id: 'scene.abend' }, { entity_id: 'light.a', area_id: 'bad' }]);
	const p = plan(h);
	expect([...p.geraete.keys()].sort()).toEqual(['light.a', 'scene.abend']);
	expect(p.kandidaten.find((k) => k.id === 'scene.vor_dem_klingeln')).toMatchObject({ art: 'szene', sichtbar: false });
	const w = { id: 'scene.vor_dem_klingeln', sichtbar: true, name: null, symbol: null, raum: null, art: null, rang: null, angaben: null };
	expect(plan(h, { ...OHNE, geraete: new Map([[w.id, w]]) }).geraete.get(w.id)).toMatchObject({ art: 'szene' });
});

it('liest nicht wieder ein, was die eigene Integration anlegt: Sonst wäre „Etwas offen“ ein offenes Fenster und das Haus nie mehr zu', () => {
	const h = haus({ 'binary_sensor.hus_etwas_offen': z('on', { device_class: 'opening' }), 'switch.hus_x': z('on'), 'binary_sensor.fenster': z('off', { device_class: 'window' }) }, [{ entity_id: 'binary_sensor.hus_etwas_offen', platform: 'hus' }, { entity_id: 'switch.hus_x', platform: 'hus' }]);
	const p = plan(h);
	expect([[...p.geraete.keys()], p.kandidaten.map((k) => k.id)]).toEqual([['binary_sensor.fenster'], ['binary_sensor.fenster']]);
});

describe('Schloss und Tor', () => {
	it('bleiben es, auch wenn in der Einrichtung etwas anderes steht: Als Rollladen ginge das Tor ohne Face ID auf', () => {
		const als = (art: string) => ({ sichtbar: true, name: null, symbol: null, raum: null, art, rang: null, angaben: null });
		const h = haus({ 'cover.tor': z('closed', { device_class: 'garage' }), 'lock.tuer': z('locked'), 'cover.markise': z('open') });
		const p = plan(h, { geraete: new Map(Object.entries({ 'cover.tor': 'rollladen', 'lock.tuer': 'schalter', 'cover.markise': 'tor' }).map(([id, art]) => [id, { id, ...als(art) }])), raeume: new Map() } as never);
		expect([...p.geraete.values()].map((d) => [d.id, d.art])).toEqual([['cover.tor', 'tor'], ['lock.tuer', 'schloss'], ['cover.markise', 'tor']]);
	});
});

describe('Eine Gruppe, die ein Garagentor ist, und Antriebe darin, die das nicht sagen', () => {
	// Im Bad: In der Garage hielte Hus auch einen Antrieb ohne Klasse für ein Tor.
	const [GRUPPE, LINKS, RECHTS, LADEN] = ['cover.beide', 'cover.links', 'cover.rechts', 'cover.laden'];
	const raum = [GRUPPE, LINKS, RECHTS, LADEN, 'cover.innen'].map((entity_id) => ({ entity_id, area_id: 'bad' }));
	const w = (id: string, x: Partial<GeraetAbweichung>) => [id, { id, sichtbar: null, name: null, symbol: null, raum: null, art: null, rang: null, angaben: null, ...x }] as const;
	const zeigt = (z: Record<string, HaZustand>, abweichungen: (readonly [string, GeraetAbweichung])[] = [], entities = raum) => {
		const p = plan(haus(z, entities), { ...OHNE, geraete: new Map(abweichungen) });
		return { arten: Object.fromEntries([...p.geraete.values()].map((d) => [d.id, d.art])), einlass: [LINKS, RECHTS, LADEN].map(p.einlass) };
	};
	const klasse = { device_class: 'garage' };
	const offen = { [LINKS]: z('open'), [RECHTS]: z('open'), [LADEN]: z('open') };
	const beide = { entity_id: [LINKS, RECHTS] };
	it('sind Tore. Zu sehen ist nur die Gruppe: Erst sie sagt, was es ist', () => {
		expect(zeigt({ [GRUPPE]: z('open', { ...klasse, ...beide }), ...offen })).toEqual({ arten: { [GRUPPE]: 'tor', [LADEN]: 'rollladen' }, einlass: [true, true, false] });
	});
	it.each<[string, (readonly [string, GeraetAbweichung])[], object]>([
		['in Hus', [w(GRUPPE, { sichtbar: false })], {}],
		['in Home Assistant', [], { hidden_by: 'user' }]
	])('Blendet jemand die Gruppe %s aus, stehen sie selbst als Tore da', (_, abweichungen, eintrag) => {
		const l = raum.map((e) => (e.entity_id === GRUPPE ? { ...e, ...eintrag } : e));
		expect(zeigt({ [GRUPPE]: z('open', { ...klasse, ...beide }), ...offen }, abweichungen, l).arten).toEqual({ [LINKS]: 'tor', [RECHTS]: 'tor', [LADEN]: 'rollladen' });
	});
	it('auch wenn das nur in der Einrichtung steht, oder erst an der Gruppe um die Gruppe', () => {
		expect(zeigt({ [GRUPPE]: z('open', beide), ...offen }, [w(GRUPPE, { art: 'tor' })])).toMatchObject({ arten: { [GRUPPE]: 'tor', [LADEN]: 'rollladen' }, einlass: [true, true, false] });
		expect(zeigt({ [GRUPPE]: z('open', { ...klasse, entity_id: ['cover.innen'] }), 'cover.innen': z('open', beide), ...offen })).toMatchObject({ arten: { [GRUPPE]: 'tor', [LADEN]: 'rollladen' }, einlass: [true, true, false] });
	});
	it('Sagt es einer davon auch selbst, stehen beide einzeln da, wie immer', () => {
		expect(zeigt({ [GRUPPE]: z('open', { ...klasse, ...beide }), ...offen, [LINKS]: z('open', klasse) }).arten).toEqual({ [LINKS]: 'tor', [RECHTS]: 'tor', [LADEN]: 'rollladen' });
	});
	it('Steckt in einer Gruppe aus Rollläden irgendwo ein Tor, bleiben die anderen darin Rollläden', () => {
		expect(zeigt({ [GRUPPE]: z('open', { entity_id: [LINKS, LADEN] }), ...offen, [LINKS]: z('open', klasse) })).toMatchObject({ arten: { [LINKS]: 'tor', [LADEN]: 'rollladen' }, einlass: [true, false, false] });
	});
});

describe('kurzname', () => {
	it('lässt den Raum weg', () => {
		expect(kurzname('Bad Decke', 'Bad')).toBe('Decke');
		expect(kurzname('Diele Spiegel', 'Diele unten')).toBe('Spiegel');
		expect(kurzname('Badewanne', 'Bad')).toBe('Badewanne');
		expect(kurzname('Bad', 'Bad')).toBe('Bad');
	});
});

describe('bauplan', () => {
	it('nimmt den Raum vom Gerät, wenn die Entity keinen hat', () => {
		const p = plan(haus({ 'light.a': z('on') }, [{ entity_id: 'light.a', device_id: 'd1' }], { geraete: [{ id: 'd1', area_id: 'bad' }] }));
		expect(p.geraete.get('light.a')?.raum).toBe('bad');
		expect(p.raeume.map((x) => x.id)).toEqual(['bad']);
	});
	it('zeigt Licht ohne Raum, Verstecktes und Diagnose nicht', () => {
		const p = plan(haus({ 'light.a': z('on'), 'light.b': z('on'), 'light.c': z('on') }, [{ entity_id: 'light.a' }, { entity_id: 'light.b', area_id: 'bad', hidden_by: 'user' }, { entity_id: 'light.c', area_id: 'bad', entity_category: 'config' }]));
		expect(p.geraete.size).toBe(0);
	});
	it('zeigt den Griff mit drei Stellungen statt des Kontakts am selben Gerät', () => {
		const griff = { options: ['closed', 'tilted', 'open'] };
		const p = plan(haus({ 'sensor.g': z('tilted', griff), 'binary_sensor.g': z('on', { device_class: 'window' }) }, [{ entity_id: 'sensor.g', device_id: 'd', area_id: 'bad' }, { entity_id: 'binary_sensor.g', device_id: 'd', area_id: 'bad' }]));
		expect([...p.geraete.keys()]).toEqual(['sensor.g']);
	});
	it('zeigt eine Gruppe, wenn die Mitglieder wie sie heißen, sonst die Mitglieder', () => {
		const e = (id: string) => ({ entity_id: id, area_id: 'bad' });
		const eine = plan(haus({ 'light.tisch': z('on', { entity_id: ['light.tisch_1', 'light.tisch_2'] }), 'light.tisch_1': z('on'), 'light.tisch_2': z('on') }, ['light.tisch', 'light.tisch_1', 'light.tisch_2'].map(e)));
		expect([...eine.geraete.keys()]).toEqual(['light.tisch']);
		const viele = plan(haus({ 'light.alle': z('on', { entity_id: ['light.a', 'light.b'] }), 'light.a': z('on'), 'light.b': z('on') }, ['light.alle', 'light.a', 'light.b'].map(e)));
		expect([...viele.geraete.keys()]).toEqual(['light.a', 'light.b']);
	});
	it('stellt Bereiche ohne Etage nach draußen, wenn sie so heißen oder es eingetragen ist', () => {
		const h = haus({ 'light.a': z('on') }, [{ entity_id: 'light.a', area_id: 'kammer' }], { bereiche: [{ area_id: 'kammer', name: 'Kammer', floor_id: null }] });
		expect(plan(haus({ 'light.a': z('on') }, [{ entity_id: 'light.a', area_id: 'garage' }])).raeume[0].etage).toBe('draussen');
		expect(plan(h).raeume[0].etage).toBe('ohne');
		expect(plan(h, { geraete: new Map(), raeume: new Map([['kammer', { id: 'kammer', sichtbar: null, name: null, etage: 'draussen', rang: null, gross: null, temperatur: null, feuchte: null }]]) }).raeume[0].etage).toBe('draussen');
	});
	it('nimmt Abweichungen vor den Vorschlag', () => {
		const h = haus({ 'light.a': z('on', { friendly_name: 'Bad Lampe 7' }), 'switch.b': z('on') }, [{ entity_id: 'light.a', area_id: 'bad' }, { entity_id: 'switch.b', area_id: 'bad' }]);
		const w = { sichtbar: null, name: null, symbol: null, raum: null, art: null, rang: null, angaben: null };
		const p = plan(h, { raeume: new Map(), geraete: new Map([['light.a', { ...w, id: 'light.a', name: 'Spiegel' }], ['switch.b', { ...w, id: 'switch.b', sichtbar: true }]]) });
		expect(p.geraete.get('light.a')).toMatchObject({ name: 'Spiegel', lang: 'Spiegel Bad' });
		expect(p.geraete.get('switch.b')?.art).toBe('schalter');
	});
	it('findet den Raumfühler und hört auf ihn', () => {
		const t = { device_class: 'temperature' };
		const p = plan(haus({ 'light.a': z('on'), 'sensor.bad_taupunkt': z('9', t), 'sensor.bad_temperatur': z('21', t) }, ['light.a', 'sensor.bad_taupunkt', 'sensor.bad_temperatur'].map((id) => ({ entity_id: id, area_id: 'bad' }))));
		expect(p.fuehler.get('bad')?.temperatur).toBe('sensor.bad_temperatur');
		expect(zuhoeren(p)).toContain('sensor.bad_temperatur');
	});
	const misst = (friendly_name: string, device_class = 'temperature') => z('5', { device_class, friendly_name });
	it('was im Raum steht, aber nicht den Raum misst, ist keiner, egal, ob es an der Kennung oder am Namen zu sehen ist', () => {
		const nicht = { 'sensor.kuhlschrank_t': misst('Kühlschrank'), 'sensor.a1': misst('Gefrierfach Temperatur'), 'sensor.a2': misst('Tiefkühler'), 'sensor.ofen_t': misst('Temperatur'), 'sensor.a3': misst('Backofen'), 'sensor.a4': misst('Fridge temperature'), 'sensor.a5': misst('Oven'), 'sensor.a6': misst('Freezer'), 'sensor.a7': misst('Water temperature') };
		const im_bad = (l: Record<string, HaZustand>) => haus({ 'light.a': z('on'), ...l }, ['light.a', ...Object.keys(l)].map((id) => ({ entity_id: id, area_id: 'bad' })));
		expect(plan(im_bad(nicht)).fuehler.get('bad')).toMatchObject({ temperatur: null, feuchte: null });
		expect(plan(im_bad({ ...nicht, 'sensor.kuechensensor_temperatur': misst('Küchensensor') })).fuehler.get('bad')?.temperatur).toBe('sensor.kuechensensor_temperatur');
		for (const name of ['Pfaffenhofen Wohnzimmer', 'Beethovenstraße']) expect(plan(im_bad({ 'sensor.x': misst(name) })).fuehler.get('bad')?.temperatur, name).toBe('sensor.x');
	});
	it('nennt der Bereich in Home Assistant seinen Fühler, gilt der, und die Einstellung in Hus geht beiden vor', () => {
		const h = haus({ 'light.a': z('on'), 'sensor.t': misst('Kurz'), 'sensor.der_richtige': misst('Raumthermostat'), 'sensor.f': misst('Feuchte', 'humidity'), 'sensor.flur': misst('Flur') }, ['light.a', 'sensor.t', 'sensor.der_richtige', 'sensor.f'].map((id) => ({ entity_id: id, area_id: 'bad' })));
		expect(plan(h).fuehler.get('bad')).toMatchObject({ temperatur: 'sensor.t', feuchte: 'sensor.f' });
		Object.assign(h.register.bereiche.find((b) => b.area_id === 'bad')!, { temperature_entity_id: 'sensor.der_richtige', humidity_entity_id: null });
		expect(plan(h).fuehler.get('bad')).toMatchObject({ temperatur: 'sensor.der_richtige', feuchte: 'sensor.f' });
		const gewaehlt = plan(h, { geraete: new Map(), raeume: new Map([['bad', { id: 'bad', sichtbar: null, name: null, etage: null, rang: null, gross: null, temperatur: 'sensor.flur', feuchte: null }]]) });
		expect(gewaehlt.fuehler.get('bad')).toEqual({ temperatur: 'sensor.flur', feuchte: 'sensor.f', von_selbst: { temperatur: 'sensor.der_richtige', feuchte: 'sensor.f' } });
		// Ist er dort gelöscht oder abgeschaltet, sucht Hus wieder selbst.
		Object.assign(h.register.bereiche.find((b) => b.area_id === 'bad')!, { temperature_entity_id: 'sensor.gibt_es_nicht' });
		expect(plan(h).fuehler.get('bad')?.temperatur).toBe('sensor.t');
	});
	it('ordnet Fernbedienung und Tastatur dem Apple TV zu', () => {
		const e = (id: string) => ({ entity_id: id, device_id: 'd', platform: 'apple_tv', config_entry_id: 'e1', area_id: 'bad' });
		const p = plan(haus({ 'media_player.tv': z('off', { supported_features: 450_487 }), 'remote.tv': z('on'), 'binary_sensor.tv_fokus': z('off') }, ['media_player.tv', 'remote.tv', 'binary_sensor.tv_fokus'].map(e)));
		expect(p.geraete.get('media_player.tv')?.fern).toEqual({ remote: 'remote.tv', tastatur: 'binary_sensor.tv_fokus', eintrag: 'e1' });
		expect(zuhoeren(p)).toContain('binary_sensor.tv_fokus');
	});
});

describe('deuten', () => {
	const d = (art: string) => ({ id: 'x', art, name: 'x', lang: 'x', raum: null, symbol: '', rang: 0 }) as Parameters<typeof deuten>[0];
	it('rechnet Helligkeit in Prozent, aus heißt keine', () => {
		expect(deuten(d('licht'), z('on', { brightness: 128, supported_color_modes: ['brightness'] }))).toMatchObject({ an: true, hell: 50, dimmbar: true });
		expect(deuten(d('licht'), z('off', { supported_color_modes: ['onoff'] }))).toMatchObject({ an: false, hell: null, dimmbar: false });
		expect(deuten(d('licht'), z('on', { brightness: 1 })).hell).toBe(1);
	});
	it('welche Weißtöne und Farben eine Lampe kann, und was davon gerade gilt', () => {
		const kann = { supported_color_modes: ['color_temp', 'xy'], min_color_temp_kelvin: 2000, max_color_temp_kelvin: 6535, brightness: 100 };
		const licht = (s: string, at: Record<string, unknown>) => {
			const { farbig, weiss, kelvin, farbe } = deuten(d('licht'), z(s, at));
			return { farbig, weiss, kelvin, farbe };
		};
		expect(licht('on', { ...kann, color_mode: 'color_temp', color_temp_kelvin: 2703, hs_color: [28, 65] })).toEqual({ farbig: true, weiss: [2000, 6535], kelvin: 2700, farbe: undefined });
		expect(licht('on', { ...kann, color_mode: 'xy', color_temp_kelvin: null, hs_color: [274.6, 99.7] })).toEqual({ farbig: true, weiss: [2000, 6535], kelvin: undefined, farbe: [275, 100] });
		// Aus nennt Home Assistant nur noch, was sie könnte.
		expect(licht('off', { ...kann, color_mode: null, color_temp_kelvin: null, hs_color: null })).toEqual({ farbig: true, weiss: [2000, 6535], kelvin: undefined, farbe: undefined });
		expect(licht('on', { supported_color_modes: ['color_temp'], color_mode: 'color_temp', color_temp_kelvin: 4000 })).toEqual({ farbig: undefined, weiss: [2000, 6500], kelvin: 4000, farbe: undefined });
		expect(licht('on', { supported_color_modes: ['brightness'], color_mode: 'brightness', brightness: 9 })).toEqual({ farbig: undefined, weiss: undefined, kelvin: undefined, farbe: undefined });
		// 359,8 Grad sind rot, nicht 360.
		expect(licht('on', { ...kann, color_mode: 'hs', hs_color: [359.8, 80] }).farbe).toEqual([0, 80]);
		// Ein LED-Streifen, der nur Farben kann: Home Assistant mischt ihm den Weißton, und er meldet ihn als Farbe.
		for (const [kelvin, ...hs] of [[2100, 30.176, 89.37], [2700, 28.395, 65.723], [4000, 26.812, 34.87], [6500, 49.231, 1.944]])
			for (const modus of ['hs', 'rgb', 'rgbw', 'rgbww']) {
				const l = licht('on', { supported_color_modes: [modus], color_mode: modus, hs_color: hs });
				expect([l.farbig, l.weiss, l.farbe, Math.abs(1e6 / l.kelvin! - 1e6 / kelvin) < 5], `${modus}, ${kelvin}`).toEqual([true, [2100, 6500], undefined, true]);
			}
		expect(licht('on', { supported_color_modes: ['rgb'], color_mode: 'rgb', hs_color: [275, 100] })).toEqual({ farbig: true, weiss: [2100, 6500], kelvin: undefined, farbe: [275, 100] });
		expect(licht('off', { supported_color_modes: ['rgb'], color_mode: null, hs_color: null })).toEqual({ farbig: true, weiss: [2100, 6500], kelvin: undefined, farbe: undefined });
	});
	it('kennt zu, gekippt und offen', () => {
		expect(['closed', 'tilted', 'open', 'off', 'on'].map((s) => deuten(d('oeffnung'), z(s)).stand)).toEqual(['zu', 'gekippt', 'offen', 'zu', 'offen']);
	});
	it('hält ein Schloss, das klemmt, nicht für zu', () => {
		expect(['locked', 'unlocked', 'jammed', 'locking'].map((s) => deuten(d('schloss'), z(s)).zu)).toEqual([true, false, false, null]);
	});
	it('sagt, wer sich nicht meldet', () => {
		expect(deuten(d('licht'), z('unavailable')).weg).toBe(true);
		expect(deuten(d('licht'), undefined).weg).toBe(true);
		expect(deuten(d('szene'), z('unknown')).weg).toBe(false);
	});
	it('ein leerer Zustand steht im Verlauf, solange es die Entity nicht gab: Offen war das Tor deshalb nicht', () => {
		for (const art of ['tor', 'rollladen', 'markise', 'schloss', 'oeffnung', 'licht']) expect(deuten({ ...d(art), id: 'cover.x' }, z('')), art).toMatchObject({ weg: true });
		expect(deuten({ ...d('tor'), id: 'cover.x' }, z('')).stand).toBeNull();
	});
	it('nennt beim Apple TV App und Titel und verrät keine Entities', () => {
		const tv = deuten({ ...d('tv'), fern: { remote: 'remote.x', tastatur: null, eintrag: 'geheim' } }, z('playing', { app_name: 'Mediathek', media_title: 'Krimi', source_list: ['Mediathek'] }), z('on'));
		expect(tv).toMatchObject({ an: true, laeuft: true, text: 'Mediathek, Krimi', tippt: true });
		expect(JSON.stringify(tv)).not.toContain('geheim');
		expect(deuten(d('tv'), z('off'), z('on'))).toMatchObject({ an: false, tippt: false });
	});
	it('merkt am Kern nur echte Änderungen', () => {
		const a = deuten(d('licht'), z('on', { brightness: 10 }));
		expect(kern(a)).toBe(kern(deuten(d('licht'), z('on', { brightness: 200 }))));
		expect(kern(a)).not.toBe(kern(deuten(d('licht'), z('off'))));
	});
});

it('was „Nachtlicht“ heißt, bekommt den Mond: Es bleibt an, wenn jemand von nebenan das Licht ausmacht', () => {
	const { register, zustaende } = haus(Object.fromEntries(['Bad Nachtlicht', 'Nachttisch', 'Night Light'].map((name, i) => [`light.l${i}`, z('on', { friendly_name: name })])), [0, 1, 2].map((i) => ({ entity_id: `light.l${i}`, area_id: 'bad' })));
	const symbol = (a = OHNE) => ['light.l0', 'light.l1', 'light.l2'].map((id) => bauplan(register, zustaende, a).geraete.get(id)!.symbol);
	expect(symbol()).toEqual(['mond', 'licht-tisch', 'mond']);
	const anders: GeraetAbweichung = { id: 'light.l0', sichtbar: null, name: null, symbol: 'licht-tisch', raum: null, art: null, rang: null, angaben: null };
	expect(symbol({ geraete: new Map([['light.l0', anders]]), raeume: new Map() })[0], 'Ein eigenes Symbol gilt').toBe('licht-tisch');
});
