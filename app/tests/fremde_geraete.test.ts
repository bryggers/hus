/**
 * Geräte, wie sie in fremden Häusern vorkommen: Türen, durch die niemand geht, Gruppen mit und ohne Raum, Fernseher anderer Hersteller,
 * Melder, Saugroboter und Ventilatoren. Hier steht, was Hus daraus macht. Was dabei an Home Assistant hinausgeht: tests/geraete_schalten.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { LEER, type Geraet, type Haus } from '#lib/haus';
import { eintrag_art, nach_art } from '#lib/einstellungen';
import { rollladen_text } from '#lib/hausbild';
import { standsatz } from '#lib/jetzt';
import type { GeraetAbweichung, RaumAbweichung } from '#lib/server/db/schema';
import { ablesen, bauplan, deuten, erkennen, waehlbar, type HaZustand, type Kandidat, type Register } from '#lib/server/ha/modell';
import { haus_json } from '#lib/server/uebersicht';

const z = (state: string, friendly_name: string, attributes: Record<string, unknown> = {}): HaZustand => ({ state, attributes: { friendly_name, ...attributes }, seit: 100 });
const w = (id: string, werte: Partial<GeraetAbweichung>): GeraetAbweichung => ({ id, sichtbar: null, name: null, symbol: null, raum: null, art: null, rang: null, angaben: null, ...werte });
type Eintrag = Partial<Register['entities'][number]> & { entity_id: string };
type HaGeraet = Partial<Register['geraete'][number]> & { id: string };

/** Küche, Wohnzimmer und Keller. `an`: an welchem Gerät und in welchem Raum etwas hängt. */
function bauen(zustaende: Record<string, HaZustand>, entities: Eintrag[] = [], { geraete = [], eigen = [], raeume = [] }: { geraete?: HaGeraet[]; eigen?: GeraetAbweichung[]; raeume?: RaumAbweichung[] } = {}) {
	const register: Register = { bereiche: [['kueche', 'Küche'], ['wohnen', 'Wohnzimmer'], ['keller', 'Keller']].map(([area_id, name]) => ({ area_id, name, floor_id: 'eg' })), etagen: [{ floor_id: 'eg', name: 'Unten', level: 0 }], geraete, entities };
	const karte = new Map(Object.entries(zustaende));
	const plan = bauplan(register, karte, { geraete: new Map(eigen.map((x) => [x.id, x])), raeume: new Map(raeume.map((x) => [x.id, x])) });
	const da: Record<string, Geraet> = Object.fromEntries([...plan.geraete.values()].map((d) => [d.id, ablesen(d, karte)]));
	const haus: Haus = { ...LEER, leitung: 'ja', etagen: plan.etagen, raeume: plan.raeume, geraete: da };
	return { plan, haus, da, ids: Object.keys(da).sort(), k: (id: string): Kandidat | undefined => plan.kandidaten.find((x) => x.id === id), satz: standsatz(haus).map((t) => t.text).join('') };
}
const e = (entity_id: string, area_id: string | null = null, mehr: Partial<Eintrag> = {}): Eintrag => ({ entity_id, area_id, ...mehr });

describe('Eine Tür, durch die niemand geht,', () => {
	const TUER = { device_class: 'door' };
	/** Ein Gerät mit seinem Kontakt und dem, was sonst daran hängt. */
	const am = (platform: string, geraet: Partial<HaGeraet>, kontakt: string, sonst: string[] = [], klasse = 'door') => {
		const l = { 'binary_sensor.x': z('on', kontakt, { device_class: klasse }), ...Object.fromEntries(sonst.map((id) => [id, z('run', id)])) };
		return bauen(l, Object.keys(l).map((id) => e(id, null, { device_id: 'd', platform })), { geraete: [{ id: 'd', area_id: 'kueche', ...geraet }] });
	};
	it.each([
		['mqtt', { name: 'Kühlschrank', model: 'Door and window sensor' }, 'Kühlschrank'],
		['mqtt', { name: 'Kontakt 5', name_by_user: 'Briefkasten' }, 'Kontakt 5 Kontakt'],
		['zha', { name: 'Paketkasten' }, 'Paketkasten Öffnung'],
		['bthome', { name: 'DIY Mailbox 3C4D' }, 'DIY Mailbox 3C4D Opening'],
		['hon', { name: 'Spülmaschine' }, 'Spülmaschine Tür offen'],
		['tuya', { name: 'Medizinschrank' }, 'Medizinschrank Tür'],
		['smartthings', { name: 'Kühlschrank' }, 'Kühlschrank Gefrierschranktür'],
		// Der Name sagt nichts, das Modell schon.
		['smartthings', { name: 'Samsung', manufacturer: 'Samsung Electronics', model: 'TP2X_REF_20K' }, 'Samsung Tür'],
		['matter', { name: 'Küche unten', model: 'Dishwasher' }, 'Küche unten Tür'],
		['homeassistant', { name: 'Tresor' }, 'Tresor']
	] as const)('zählt nicht zu „Alles zu“: %s, %o, „%s“', (platform, geraet, kontakt) => {
		const x = am(platform, geraet, kontakt);
		expect([x.ids, x.satz, x.k('binary_sensor.x')]).toMatchObject([[], 'Alles aus.', { art: 'oeffnung', sichtbar: false }]);
	});
	it('verrät sich bei SmartThings und Tuya auch daran, was am selben Gerät hängt', () => {
		expect(am('smartthings', { name: 'Gerät' }, 'Gerät Tür', ['sensor.gerat_machine_state', 'sensor.gerat_completion_time']).ids).toEqual([]);
		// Ein Türkontakt, der daneben nur seine Batterie und die Temperatur nennt, ist einer.
		expect(am('smartthings', { name: 'Multisensor' }, 'Multisensor Tür', ['sensor.multisensor_battery', 'sensor.multisensor_temperature']).ids).toEqual(['binary_sensor.x']);
		// An einem selbst gebauten Kasten hängt beides: der Kontakt der Kellertür und die Waschmaschine.
		expect(am('esphome', { name: 'Kasten' }, 'Kasten Kontakt', ['sensor.kasten_waschmaschine_status']).ids).toEqual(['binary_sensor.x']);
	});
	it('bei MQTT erst, wenn zwei daneben nach Programm klingen: Dort hängt auch mancher selbst gebaute Kasten', () => {
		const mqtt = (...sonst: string[]) => am('mqtt', { name: 'SMV6ZCX49E', manufacturer: 'Bosch' }, 'SMV6ZCX49E Door', sonst).ids;
		expect(mqtt('sensor.smv6zcx49e_operation_state', 'sensor.smv6zcx49e_program_progress', 'sensor.smv6zcx49e_remaining_program_time')).toEqual([]);
		expect(mqtt('sensor.smv6zcx49e_operation_state')).toEqual(['binary_sensor.x']);
		// Zigbee2MQTT nennt neben dem Kontakt nur Batterie und Empfang.
		expect(mqtt('sensor.smv6zcx49e_battery', 'sensor.smv6zcx49e_voltage', 'sensor.smv6zcx49e_linkquality')).toEqual(['binary_sensor.x']);
		// Steht dabei, welche Maschine es ist, hängt sie nur mit am Kasten, und der Kontakt gehört nicht zu ihr.
		expect(mqtt('sensor.kasten_waschmaschine_programm', 'sensor.kasten_waschmaschine_restzeit')).toEqual(['binary_sensor.x']);
	});
	it.each([
		['Haustür', 'door'], ['Kellertür Waschmaschine', 'door'], ['Fenster Spülmaschine', 'door'], ['Fenster über dem Backofen', 'window'], ['Tür Waschmaschinenraum', 'door'], ['Tür Kühlraum', 'door'],
		['Schranke', 'opening'], ['Schranken Hof', 'opening'], ['Schrankraum Tür', 'door'], ['Front Door Mailbox', 'door'], ['Trocknerraum', 'door'], ['Terrassentür', 'door'], ['Garagentür Kühlschrank', 'door'],
		['Freezer Room Door', 'door'], ['Laundry Washer Room Door', 'door'], ['Dryer Room Door', 'door'], ['Tresorraum', 'door']
	])('ist nicht, was bloß so ähnlich heißt oder daneben liegt: „%s“', (name, klasse) => expect(am('mqtt', { name }, name, [], klasse).ids).toEqual(['binary_sensor.x']));
	it.each(['Fridge Door', 'Laundry Room Washer Door', 'Dishwasher', 'Mailbox', 'Kitchen Freezer'])('auch auf Englisch: „%s“', (name) => expect(am('mqtt', { name }, name).ids).toEqual([]));
	describe('an der inzwischen ein anderer Name steht: Der Sensor ist umgezogen,', () => {
		const KUEHL = { name: 'Kühlschrank' };
		const umbenannt = (in_hus: string | null, in_ha: string | null = null, geraet: Partial<HaGeraet> = KUEHL, platform = 'zha') =>
			bauen({ 'binary_sensor.kuhlschrank_tur': z('on', `${geraet.name_by_user ?? geraet.name} ${in_ha ?? 'Tür'}`, TUER), 'binary_sensor.haustuer': z('off', 'Haustür', TUER) }, [e('binary_sensor.kuhlschrank_tur', null, { device_id: 'd', platform, name: in_ha }), e('binary_sensor.haustuer', 'keller')], { geraete: [{ id: 'd', area_id: 'wohnen', ...geraet }], eigen: in_hus ? [w('binary_sensor.kuhlschrank_tur', { name: in_hus })] : [] });
		it('es zählt, wie ihn jemand in Hus genannt hat', () => {
			for (const name of ['Tür zum Garten', 'Terrasse', 'Balkon', 'Wintergarten', 'Wohnzimmer links']) expect(umbenannt(name).satz, name).toMatch(/ offen, alles aus\.$/);
			for (const name of ['Kühlschrank', 'Getränkekühlschrank Balkon']) expect(umbenannt(name).satz, name).toBe('Alles zu, alles aus.');
		});
		it('sonst, wie er in Home Assistant heißt, auch wenn dort das Gerät und die Kennung noch die alten sind', () => {
			expect([umbenannt(null, 'Balkon').satz, umbenannt(null, null, { name: 'Kühlschrank', name_by_user: 'Balkon' }).satz]).toEqual(['Kühlschrank Balkon Wohnzimmer offen, alles aus.', 'Balkon Tür Wohnzimmer offen, alles aus.']);
		});
		it('„Tür“ oder „Kontakt 5“ sagt nicht, welche: Dann zählt weiter, was sonst noch dasteht', () => {
			for (const x of [umbenannt('Tür'), umbenannt('Kontakt 5'), umbenannt(null, 'Tür'), umbenannt(null)]) expect(x.satz).toBe('Alles zu, alles aus.');
			// Am Modell ändert ein Name nichts: Der Kontakt sitzt fest im Gerät.
			expect(umbenannt('Küche unten', null, { name: 'Küche', model: 'Dishwasher' }, 'matter').satz).toBe('Alles zu, alles aus.');
		});
	});
	it('lässt sich in den Einstellungen trotzdem zeigen und zählt dann', () => {
		const l = { 'binary_sensor.x': z('on', 'Briefkasten', TUER) };
		expect(bauen(l, [], { eigen: [w('binary_sensor.x', { sichtbar: true })] }).satz).toBe('Briefkasten offen, alles aus.');
		expect(bauen(l).k('binary_sensor.x')?.am_geraet).toBe(true);
	});
	it('hat sie schon jemand zur Innentür gemacht, bleibt sie unter „Drinnen“ stehen', () => {
		const x = bauen({ 'binary_sensor.x': z('on', 'Kühlschrank', TUER) }, [], { eigen: [w('binary_sensor.x', { angaben: { innen: true } })] });
		expect([x.ids, x.satz]).toEqual([['binary_sensor.x'], 'Alles aus.']);
	});
	it('holt auch keine Gruppe zurück, in der sie steckt', () => {
		const l = { 'binary_sensor.alle': z('on', 'Alle Türen', { ...TUER, entity_id: ['binary_sensor.haustuer', 'binary_sensor.kuehl'] }), 'binary_sensor.haustuer': z('off', 'Haustür', TUER), 'binary_sensor.kuehl': z('on', 'Kühlschrank', TUER) };
		expect([bauen(l).ids, bauen(l).satz]).toEqual([['binary_sensor.haustuer'], 'Alles zu, alles aus.']);
		const nur = { 'binary_sensor.geraete': z('on', 'Küche', { ...TUER, entity_id: ['binary_sensor.kuehl', 'binary_sensor.spuel'] }), 'binary_sensor.kuehl': z('on', 'Kühlschrank', TUER), 'binary_sensor.spuel': z('off', 'Spülmaschine', TUER) };
		expect(bauen(nur).ids).toEqual([]);
	});
	it('Autos, Saunen und Öfen erkennt Hus schon an der Integration', () => {
		for (const platform of ['teslemetry', 'home_connect', 'hon', 'huum', 'fumis']) expect(am(platform, { name: 'X' }, 'X Tür').ids, platform).toEqual([]);
	});
});

describe('Eine Gruppe, von der nur sie selbst einen Raum hat,', () => {
	const an = (name: string, mehr = {}) => z('on', name, { supported_color_modes: ['brightness'], ...mehr });
	const zwei = { 'light.hue_1': an('Hue 1'), 'light.hue_2': an('Hue 2') };
	it('steht für ihre Lampen: Sonst fehlte beides, und der Satz sagte „alles aus“', () => {
		const x = bauen({ 'light.essen': an('Esszimmer', { entity_id: ['light.hue_1', 'light.hue_2'] }), ...zwei }, [e('light.essen', 'wohnen'), e('light.hue_1'), e('light.hue_2')]);
		expect([x.ids, x.satz]).toEqual([['light.essen'], 'Ein Licht an.']);
		// Dann fehlt ihnen auch nichts: „Geräte ohne Raum“ nennt sie nicht.
		expect(x.plan.kandidaten.filter((k) => k.ohne_raum)).toEqual([]);
	});
	it.each([['cover', { device_class: 'shutter' }], ['climate', { hvac_modes: ['heat'] }]])('auch bei %s', (d, at) => {
		const x = bauen({ [`${d}.g`]: z('open', 'Alle', { ...at, entity_id: [`${d}.a`, `${d}.b`] }), [`${d}.a`]: z('open', 'A', at), [`${d}.b`]: z('open', 'B', at) }, [e(`${d}.g`, 'wohnen'), e(`${d}.a`), e(`${d}.b`)]);
		expect(x.ids).toEqual([`${d}.g`]);
	});
	it('auch, wenn dazwischen noch eine Gruppe ohne Raum liegt, egal, welche zuerst kommt', () => {
		const l = { 'light.innen': an('Innen', { entity_id: ['light.hue_1', 'light.hue_2'] }), 'light.essen': an('Esszimmer', { entity_id: ['light.innen'] }), ...zwei };
		for (const reihe of [Object.entries(l), Object.entries(l).toReversed()]) {
			const x = bauen(Object.fromEntries(reihe), [e('light.essen', 'wohnen')]);
			expect([x.ids, x.plan.kandidaten.filter((k) => k.ohne_raum).length]).toEqual([['light.essen'], 0]);
		}
	});
	it('hat eine der Lampen selbst einen, stehen die Lampen da, die einen haben, und keine zählt doppelt', () => {
		const l = { 'light.essen': an('Esszimmer', { entity_id: ['light.hue_1', 'light.hue_2'] }), ...zwei };
		const x = bauen(l, [e('light.essen', 'wohnen'), e('light.hue_1', 'wohnen'), e('light.hue_2')]);
		expect([x.ids, x.satz, x.k('light.hue_2')?.ohne_raum]).toEqual([['light.hue_1'], 'Ein Licht an.', true]);
		const tief = { ...l, 'light.haus': an('Haus', { entity_id: ['light.essen'] }) };
		for (const reihe of [Object.entries(tief), Object.entries(tief).toReversed()]) expect(bauen(Object.fromEntries(reihe), [e('light.haus', 'wohnen'), e('light.hue_1', 'wohnen')]).ids).toEqual(['light.hue_1']);
	});
	it('hat sie selbst auch keinen, fehlt der Raum den Lampen', () => {
		const x = bauen({ 'light.essen': an('Esszimmer', { entity_id: ['light.hue_1', 'light.hue_2'] }), ...zwei });
		expect([x.ids, x.plan.kandidaten.filter((k) => k.ohne_raum).map((k) => k.id)]).toEqual([[], ['light.hue_1', 'light.hue_2']]);
	});
});

describe('Eine Gruppe von ZHA oder deCONZ, die ihre Lampen nicht nennt,', () => {
	const an = (name: string, mehr = {}) => z('on', name, { supported_color_modes: ['brightness'], ...mehr });
	const lampen = { 'light.a': an('Decke'), 'light.b': an('Stehlampe') };
	const zha = (id: string, mehr = {}) => e(id, 'wohnen', { platform: 'zha', ...mehr });
	const mit = (name: string, l: Record<string, HaZustand> = lampen, eintraege = [zha('light.a'), zha('light.b')], eigen: GeraetAbweichung[] = []) =>
		bauen({ 'light.g': an(name), ...l }, [zha('light.g', { device_id: 'g' }), ...eintraege], { geraete: [{ id: 'g', model: 'Group' }], eigen });
	it('zählt nicht zusätzlich, wenn sie heißt wie ihr Raum', () => {
		for (const name of ['Wohnzimmer', 'Wohnzimmer Alle', 'Licht Wohnzimmer']) expect([mit(name).ids, mit(name).k('light.g')?.sichtbar], name).toEqual([['light.a', 'light.b'], false]);
		const deconz = bauen({ 'light.g': an('Wohnzimmer', { is_deconz_group: true }), ...lampen }, [e('light.g', 'wohnen', { platform: 'deconz' }), ...['light.a', 'light.b'].map((id) => e(id, 'wohnen', { platform: 'deconz' }))]);
		expect(deconz.ids).toEqual(['light.a', 'light.b']);
	});
	it('bleibt, wenn sie für etwas anderes stehen könnte: Lieber eine Lampe zu viel, als dass eine fehlt', () => {
		expect(mit('Esstisch').ids, 'eigener Name').toHaveLength(3);
		expect(mit('Wohnzimmer', { 'light.a': an('Decke') }, [zha('light.a')]).ids, 'nur eine daneben').toHaveLength(2);
		expect(mit('Wohnzimmer', { ...lampen, 'light.c': an('Spot') }, [zha('light.a'), zha('light.b'), zha('light.c', { hidden_by: 'user' })]).ids, 'ihre Lampen blendet Home Assistant aus').toContain('light.g');
		expect(mit('Wohnzimmer', lampen, [e('light.a', 'wohnen', { platform: 'hue' }), e('light.b', 'wohnen', { platform: 'hue' })]).ids, 'aus einer anderen Integration').toHaveLength(3);
		expect(mit('Wohnzimmer', lampen, undefined, [w('light.g', { rang: 3 })]).ids, 'jemand hat sie eingerichtet').toHaveLength(3);
	});
});

describe('Ein Apple TV', () => {
	/** Ohne Verbindung nennt Home Assistant nur, was jeder kann. Das Starten von Apps fehlt darin. */
	const [WACH, WEG] = [450_487, 448_439];
	const eins = (supported_features: number, model: string | null, state = 'off') =>
		bauen({ 'media_player.tv': z(state, 'Apple TV', { supported_features }) }, [e('media_player.tv', null, { device_id: 'd', platform: 'apple_tv' })], { geraete: [{ id: 'd', area_id: 'wohnen', model }] });
	it('bleibt einer, wenn Home Assistant ihn verliert: Das sagt sein Modell', () => {
		for (const model of ['Apple TV 4K', 'Apple TV 4K (gen 3)', 'AppleTV14,1']) expect([eins(WACH, model).ids, eins(WEG, model, 'unknown').da['media_player.tv']], model).toMatchObject([['media_player.tv'], { art: 'tv', weg: true }]);
	});
	it('ein HomePod ist keiner, auch wenn er einmal mehr nennt. Weiß niemand das Modell, zählt wie bisher, was er kann', () => {
		for (const model of ['HomePod', 'HomePod Mini', 'HomePod (gen 2)']) expect(eins(WACH, model).da['media_player.tv'].art, model).toBe('homepod');
		for (const model of ['AirPort Express (gen 2)', 'AudioAccessory6,1', 'Music/iTunes']) expect(eins(WACH, model).ids, model).toEqual([]);
		for (const model of [null, 'Unknown']) expect([eins(WACH, model).ids, eins(WEG, model).ids]).toEqual([['media_player.tv'], []]);
	});
	it('hat eine Fernbedienung, andere Fernseher nicht', () => {
		expect(eins(WACH, 'Apple TV 4K').da['media_player.tv'].ohne_fernbedienung).toBeUndefined();
	});
});

describe('Ein Fernseher eines anderen Herstellers', () => {
	const TV = { device_class: 'tv' };
	/** An und aus kann er, oder nur aus. */
	const [BEIDES, NUR_AUS] = [{ ...TV, supported_features: 128 + 256 + 2048 }, { ...TV, supported_features: 256 + 2048 }];
	const tv = (id: string, platform: string, area_id: string | null = 'wohnen', mehr = {}) => e(`media_player.${id}`, area_id, { platform, ...mehr });
	it('steht von selbst da, mit dem, was läuft, und ohne Fernbedienung', () => {
		const lesen = (state: string, at: Record<string, unknown>) => bauen({ 'media_player.lg': z(state, 'Wohnzimmer LG', { ...BEIDES, source_list: ['HDMI 1', 'Netflix'], ...at }) }, [tv('lg', 'webostv')]).da['media_player.lg'];
		expect(lesen('on', { source: 'HDMI 1' })).toMatchObject({ art: 'tv', name: 'LG', lang: 'LG Wohnzimmer', an: true, laeuft: false, text: 'HDMI 1', ohne_fernbedienung: true, symbol: 'fernseher' });
		// Seine Quellen sind keine Apps für die Fernbedienung des Apple TV.
		expect(lesen('on', {}).apps).toBeUndefined();
		expect(lesen('playing', { source: 'Live TV', media_title: 'Das Erste' })).toMatchObject({ laeuft: true, text: 'Live TV, Das Erste' });
		expect(lesen('playing', { app_name: 'Netflix', source: 'Netflix', media_title: 'Netflix' }).text).toBe('Netflix');
		expect(lesen('off', { source: 'HDMI 1' })).toMatchObject({ an: false, text: undefined });
	});
	it('nennt keine Kennung eines Programms: „com.netflix.ninja“ sagt niemandem etwas', () => {
		const text = (app_name: string) => deuten({ id: 'media_player.a', art: 'tv', name: 'A', lang: 'A', raum: null, symbol: '', rang: 1 }, z('on', 'A', { app_name })).text;
		expect(['com.netflix.ninja', 'tv.twitch.android.app', 'org.xbmc.kodi', 'Disney+', 'Joyn', 'ARD Mediathek', 'waipu.tv'].map(text)).toEqual([undefined, undefined, undefined, 'Disney+', 'Joyn', 'ARD Mediathek', 'waipu.tv']);
	});
	it('kann ihn Home Assistant nicht einschalten, steht das dabei', () => {
		const [a, b] = [BEIDES, NUR_AUS].map((at) => bauen({ 'media_player.x': z('off', 'X', at) }, [tv('x', 'samsungtv')]).da['media_player.x']);
		expect([a.ohne_an, a.ohne_aus, b.ohne_an, b.ohne_aus]).toEqual([undefined, undefined, true, undefined]);
	});
	it('ein Lautsprecher, ein Verstärker und der Bildschirm von Music Assistant sind keine', () => {
		for (const [klasse, platform] of [['speaker', 'sonos'], ['receiver', 'denonavr'], [undefined, 'spotify'], ['tv', 'music_assistant']] as const) expect(erkennen('media_player.x', z('on', 'X', { device_class: klasse }), platform), platform).toBeNull();
	});
	it('ein Chromecast sagt nicht, ob er ein Fernseher ist: Er lässt sich auswählen', () => {
		expect([erkennen('media_player.x', z('on', 'X'), 'cast'), waehlbar('media_player.x', z('on', 'X'), 'cast'), waehlbar('media_player.x', z('on', 'X', { device_class: 'speaker' }), 'cast'), waehlbar('media_player.x', z('on', 'X'), 'sonos')]).toEqual([null, 'tv', null, null]);
	});

	it('ist er über Nacht ganz aus, fehlt deshalb in Programmen nichts. Ein Apple TV meldet sich auch dann', () => {
		const x = bauen({ 'media_player.lg': z('unavailable', 'LG', BEIDES), 'media_player.apple': z('unavailable', 'Apple TV') }, [tv('lg', 'webostv'), tv('apple', 'apple_tv', null, { device_id: 'd' })], { geraete: [{ id: 'd', model: 'Apple TV 4K' }] });
		expect(haus_json(x.haus).stumm.map((g) => g.id)).toEqual(['media_player.apple']);
	});

	it.each(['wohnen', 'keller'])('zeigt zwei gleich benannte Fernseher über verschiedene Integrationen, den zweiten in %s', (raum) => {
		const beide = { 'media_player.a': z('on', 'Fernseher', BEIDES), 'media_player.b': z('on', 'Fernseher', BEIDES) };
		expect(bauen(beide, [tv('a', 'webostv'), tv('b', 'samsungtv', raum)]).ids).toEqual(Object.keys(beide));
		const geraete = [{ id: 'a', identifiers: [['webostv', '123']] }, { id: 'b', identifiers: [['samsungtv', '123']] }];
		const eintraege = [tv('a', 'webostv', 'wohnen', { device_id: 'a' }), tv('b', 'samsungtv', raum, { device_id: 'b' })];
		expect(bauen(beide, eintraege, { geraete }).ids).toEqual(Object.keys(beide));
		expect(bauen(beide, eintraege, { geraete, eigen: [w('media_player.a', { sichtbar: false })] }).ids).toEqual(['media_player.b']);
	});

	describe('derselbe über zwei Integrationen', () => {
		it('steht einmal da: der, der sich an- und ausschalten lässt, sonst seine eigene Integration', () => {
			const zwei = (a: Record<string, unknown>, b: Record<string, unknown>, eigen: GeraetAbweichung[] = []) =>
				bauen({ 'media_player.lg': z('on', 'LG', a), 'media_player.zweiter': z('on', 'LG TV', b) }, [tv('lg', 'webostv', 'wohnen', { device_id: 'd' }), tv('zweiter', 'cast', 'wohnen', { device_id: 'd' })], { eigen }).ids.map((id) => id.slice(13));
			expect([zwei(BEIDES, BEIDES), zwei(NUR_AUS, BEIDES), zwei(NUR_AUS, NUR_AUS)]).toEqual([['lg'], ['zweiter'], ['lg']]);
			expect(zwei(BEIDES, BEIDES, [w('media_player.zweiter', { sichtbar: true })]), 'Wer einen auswählt, meint den').toEqual(['zweiter']);
			expect(zwei(BEIDES, BEIDES, [w('media_player.zweiter', { sichtbar: true }), w('media_player.lg', { sichtbar: true })]), 'oder beide').toEqual(['lg', 'zweiter']);
			expect(zwei(BEIDES, BEIDES, [w('media_player.lg', { sichtbar: false })]), 'Ist er ausgeblendet, kommt nicht der andere nach').toEqual([]);
		});
		it('auch am selben Gerät im Register, egal in welchem Raum', () => {
			const x = bauen({ 'media_player.a': z('on', 'A', BEIDES), 'media_player.b': z('on', 'B', BEIDES) }, [tv('a', 'androidtv_remote', null, { device_id: 'd' }), tv('b', 'braviatv', null, { device_id: 'd' })], { geraete: [{ id: 'd', area_id: null }] });
			expect(x.ids).toEqual(['media_player.b']);
		});
		it('erkennt die gemeinsame Gerätekennung und lässt den zweiten Fernseher und das Apple TV daneben stehen', () => {
			const x = bauen(
				{ 'media_player.a': z('on', 'A', BEIDES), 'media_player.b': z('on', 'B', BEIDES), 'media_player.s': z('on', 'S', BEIDES), 'media_player.apple': z('on', 'Apple TV', { supported_features: 450_487 }) },
				[tv('a', 'samsungtv', 'wohnen', { device_id: 'a' }), tv('b', 'samsungtv'), tv('s', 'smartthings', 'wohnen', { device_id: 's' }), tv('apple', 'apple_tv', 'wohnen', { device_id: 'a' })],
				{ geraete: [{ id: 'a', identifiers: [['samsungtv', 'abc'], ['smartthings', 'xyz']] }, { id: 's', identifiers: [['smartthings', 'xyz']] }] }
			);
			expect(x.ids).toEqual(['media_player.a', 'media_player.apple', 'media_player.b']);
		});
	});
});

describe('Ventilator und Luftbefeuchter', () => {
	it('lassen sich als Schalter auswählen, von selbst stehen sie nicht da', () => {
		const l = { 'fan.decke': z('on', 'Deckenventilator'), 'humidifier.bad': z('off', 'Luftbefeuchter') };
		const eintraege = [e('fan.decke', 'wohnen'), e('humidifier.bad', 'keller')];
		const x = bauen(l, eintraege);
		expect([x.ids, x.k('fan.decke'), x.k('humidifier.bad')]).toMatchObject([[], { art: 'schalter', sichtbar: false }, { art: 'schalter', sichtbar: false }]);
		const da = bauen(l, eintraege, { eigen: [w('fan.decke', { sichtbar: true }), w('humidifier.bad', { sichtbar: true })] }).da;
		expect([da['fan.decke'], da['humidifier.bad']]).toMatchObject([{ art: 'schalter', an: true, symbol: 'ventilator' }, { art: 'schalter', an: false, symbol: 'befeuchter' }]);
	});
});

describe('Ein Schalter, den Home Assistant als Licht anzeigt,', () => {
	const LICHT = { supported_color_modes: ['onoff'] };
	/** So legt es Home Assistant an: ein Licht am selben Gerät, das den Schalter kennt, aber nicht dessen Bereich. Der Schalter ist danach ausgeblendet. */
	const x = ({ schalter = null, geraet = null, licht = null, eigen = [] }: { schalter?: string | null; geraet?: string | null; licht?: string | null; eigen?: GeraetAbweichung[] }) =>
		bauen(
			{ 'switch.kanal_2': z('on', 'Relais Kanal 2'), 'light.kanal_2': z('on', 'Relais Kanal 2', LICHT) },
			[e('switch.kanal_2', schalter, { device_id: 'd', platform: 'shelly', hidden_by: 'integration' }), e('light.kanal_2', licht, { device_id: 'd', platform: 'switch_as_x', steht_fuer: 'switch.kanal_2' })],
			{ geraete: [{ id: 'd', area_id: geraet }], eigen }
		);
	it('hängt dort, wo der Schalter hängt: An einem Relais mit zwei Kanälen steht der Raum oft nur am Schalter', () => {
		expect([x({ schalter: 'wohnen' }), x({ schalter: 'wohnen', geraet: 'keller' })].map((b) => [b.ids, b.da['light.kanal_2']?.raum])).toEqual(Array(2).fill([['light.kanal_2'], 'wohnen']));
		expect(x({ eigen: [w('switch.kanal_2', { raum: 'kueche' })] }).da['light.kanal_2'].raum, 'auch, wenn das nur in Hus steht').toBe('kueche');
	});
	it('sagt jemand etwas anderes, gilt das', () => {
		expect([x({ schalter: 'wohnen', licht: 'keller' }), x({ schalter: 'wohnen', eigen: [w('light.kanal_2', { raum: 'kueche' })] }), x({ geraet: 'keller' })].map((b) => b.da['light.kanal_2'].raum)).toEqual(['keller', 'kueche', 'keller']);
	});
	it('weiß niemand, wo der Schalter hängt, fehlt auch dem Licht der Raum', () => {
		const b = x({});
		expect([b.ids, b.k('light.kanal_2')?.ohne_raum]).toEqual([[], true]);
	});
});

describe('Ein Saugroboter', () => {
	const KANN = { supported_features: 8192 + 16 + 4 };
	const lesen = (state: string, at: Record<string, unknown> = KANN) => bauen({ 'vacuum.robi': z(state, 'Küche Robi', at) }, [e('vacuum.robi', 'kueche', { platform: 'roborock' })]).da['vacuum.robi'];
	it('steht in seinem Raum und sagt, was er tut', () => {
		expect(lesen('docked')).toMatchObject({ art: 'sauger', name: 'Robi', raum: 'kueche', macht: 'station', an: false, symbol: 'sauger' });
		expect(['cleaning', 'returning', 'paused', 'idle', 'error'].map((s) => [lesen(s).macht, lesen(s).an, !!lesen(s).stoerung])).toEqual([['saugt', true, false], ['heim', false, false], ['steht', false, false], ['steht', false, false], ['steht', false, true]]);
		// Was Hus nicht versteht, sähe sonst aus wie „in der Station“.
		expect([lesen('mopping').weg, lesen('unavailable').weg]).toEqual([true, true]);
	});
	it('nennt, was er nicht kann', () => {
		expect([lesen('docked').ohne_an, lesen('docked').ohne_heim, lesen('docked', { supported_features: 4 }).ohne_an, lesen('docked', { supported_features: 4 }).ohne_heim]).toEqual([undefined, undefined, true, true]);
	});
	it('ein selbstreinigendes Katzenklo meldet sich in Home Assistant auch als Staubsauger, ist aber keiner', () => {
		expect(bauen({ 'vacuum.klo': z('cleaning', 'Katzenklo') }, [e('vacuum.klo', 'kueche', { platform: 'litterrobot' })]).ids).toEqual([]);
	});
	it('wer ihn schon als Gerät oder Schalter eingetragen hat, behält ihn so', () => {
		const als = (art: string) => bauen({ 'vacuum.robi': z('cleaning', 'Robi') }, [e('vacuum.robi', 'kueche')], { eigen: [w('vacuum.robi', { art })] }).da['vacuum.robi'].art;
		expect(['maschine', 'schalter'].map(als)).toEqual(['maschine', 'schalter']);
	});
});

describe('Ein Melder', () => {
	const melder = (klasse: string, name: string, state = 'on', raum: string | null = 'keller', id = 'binary_sensor.m') => bauen({ [id]: z(state, name, { device_class: klasse }) }, [e(id, raum)]);
	it('sagt, was ist und wo', () => {
		expect([['moisture', 'Wassersensor'], ['smoke', 'Rauchmelder'], ['gas', 'Gasmelder'], ['carbon_monoxide', 'CO-Melder']].map(([k, n]) => melder(k, n).da['binary_sensor.m'])).toMatchObject([
			{ art: 'melder', melder: 'wasser', lang: 'Wasser im Keller', an: true },
			{ melder: 'rauch', lang: 'Rauch im Keller' },
			{ melder: 'gas', lang: 'Gas im Keller' },
			{ melder: 'kohlenmonoxid', lang: 'Kohlenmonoxid im Keller' }
		]);
		expect(melder('smoke', 'Melder', 'on', 'kueche').da['binary_sensor.m'].lang).toBe('Rauch in der Küche');
		expect(melder('smoke', 'Rauchmelder Diele', 'on', null).da['binary_sensor.m'].lang, 'ohne Raum steht da, wer es meldet').toBe('Rauch, meldet Rauchmelder Diele');
	});
	it('bringt keinen Raum in die App, in dem es sonst nichts gibt, und lässt sich ausblenden', () => {
		expect(melder('moisture', 'Wassersensor').haus.raeume).toEqual([]);
		const l = { 'binary_sensor.m': z('on', 'Wassersensor', { device_class: 'moisture' }) };
		expect(bauen(l, [e('binary_sensor.m', 'keller')], { eigen: [w('binary_sensor.m', { sichtbar: false })] }).ids).toEqual([]);
		// Der Raum ist ausgeblendet, weil es dort nichts zu schalten gibt. Wasser steht dort trotzdem.
		const raum: RaumAbweichung = { id: 'keller', sichtbar: false, name: null, etage: null, rang: null, gross: null, temperatur: null, feuchte: null };
		expect(bauen(l, [e('binary_sensor.m', 'keller')], { raeume: [raum] }).ids).toEqual(['binary_sensor.m']);
	});
	it.each(['Regensensor', 'Rain sensor', 'Regen erkannt', 'Es regnet', 'Raining', 'Luftreiniger Wassertank', 'Water tank attached', 'Bodenfeuchte Tomaten', 'Pflanzensensor Ficus', 'Zimmerpflanze Feuchtigkeit', 'Blumentopf Feuchtigkeit', 'Hochbeet Feuchtigkeit', 'Regenwassersensor', 'Bad Luftfeuchtigkeit zu hoch', 'Schimmelgefahr'])('ist nicht, was Regen, einen Tank, Blumenerde oder die Luft meint: „%s“', (name) => {
		const x = melder('moisture', name);
		expect([x.ids, x.k('binary_sensor.m')]).toMatchObject([[], { art: 'melder', sichtbar: false }]);
	});
	it.each(['Wassermelder Dachboden', 'Drain pan leak', 'Wassermelder Trainingsraum', 'Leckage Öltank', 'Spülmaschine Leck', 'Rainer Feuchtigkeit', 'Blumenladen Feuchtigkeit', 'Regenbogengruppe Feuchtigkeit', 'Plant Room Moisture', 'Bewässerung Leck', 'Wassermelder Regentonne', 'Wassersensor Pflanzkeller'])('„%s“ ist einer', (name) => expect(melder('moisture', name).ids).toEqual(['binary_sensor.m']));
	it.each([['smoke', 'Vernetzter Rauchmelder Küche Rauch'], ['smoke', 'Regenbogengruppe Rauch'], ['smoke', 'Blumenladen Rauch'], ['carbon_monoxide', 'Kohlenmonoxid Pflanzkeller'], ['gas', 'Gasmelder Gießen'], ['gas', 'Bewässerungskeller Gas']])('Rauch und Gas meint immer Rauch und Gas, egal, wie der Melder oder der Raum heißt: %s, „%s“', (klasse, name) => {
		const x = melder(klasse, name);
		expect([x.ids, x.satz]).toEqual([['binary_sensor.m'], expect.stringMatching(/^(Rauch|Kohlenmonoxid|Gas) im Keller, seit /)]);
	});
	describe('der nur weitersagt, dass ein anderer anschlägt (Matter),', () => {
		/** Zwei Melder von Matter. Jeder hat eine Entity für seinen eigenen Rauch und eine dafür, dass ein vernetzter anschlägt. */
		const vernetzt = (kueche: string, flur: string, sagt_weiter: string, klasse = 'smoke', schluessel = 'interconnected_smoke_alarm') =>
			bauen(
				{ 'binary_sensor.kueche': z(kueche, 'Rauchmelder Küche Rauch', { device_class: klasse }), 'binary_sensor.keller': z(flur, 'Rauchmelder Keller Rauch', { device_class: klasse }), 'binary_sensor.kueche_2': z(sagt_weiter, 'Rauchmelder Küche Vernetzter Rauchmelder', { device_class: klasse }), 'binary_sensor.keller_2': z(sagt_weiter, 'Rauchmelder Keller Vernetzter Rauchmelder', { device_class: klasse }) },
				[e('binary_sensor.kueche', 'kueche'), e('binary_sensor.keller', 'keller'), e('binary_sensor.kueche_2', 'kueche', { translation_key: schluessel }), e('binary_sensor.keller_2', 'keller', { translation_key: schluessel })]
			);
		it('fehlt, solange einer weiß, wo es ist', () => {
			for (const [x, wo] of [[vernetzt('on', 'off', 'on'), 'in der Küche'], [vernetzt('off', 'on', 'on'), 'im Keller']] as const) {
				expect(x.satz).toContain(`Rauch ${wo}, seit `);
				expect(x.satz).not.toMatch(/im Haus|mehr/);
			}
		});
		it('kennt Hus nur die Weiterleitung, bleibt der Ort unbekannt', () => {
			const x = vernetzt('off', 'off', 'on');
			expect(x.satz).toMatch(/^Rauchalarm, Ort unbekannt/);
			expect(x.satz).not.toMatch(/mehr|Küche|Keller/);
			expect([x.da['binary_sensor.kueche_2'].raum, x.k('binary_sensor.kueche_2')?.raum], 'In den Einstellungen steht er, wo er hängt').toEqual([null, 'kueche']);
			expect(vernetzt('off', 'off', 'on', 'carbon_monoxide', 'interconnected_co_alarm').satz).toMatch(/^Kohlenmonoxid im Haus/);
			expect(vernetzt('off', 'off', 'off').satz).toBe('Alles aus.');
		});
	});
	it('die Alarmanlage zählt nur, wenn sie auslöst oder gleich auslöst', () => {
		const lesen = (state: string) => bauen({ 'alarm_control_panel.haus': z(state, 'Alarmanlage') }, [e('alarm_control_panel.haus', 'kueche')]).da['alarm_control_panel.haus'];
		expect(['disarmed', 'arming', 'armed_away', 'armed_night', 'disarming'].map((s) => [lesen(s).an, lesen(s).text, lesen(s).seit])).toEqual(Array(5).fill([false, undefined, 0]));
		expect([lesen('triggered'), lesen('pending')]).toMatchObject([{ art: 'melder', melder: 'alarm', an: true, lang: 'Alarmanlage ausgelöst' }, { an: true, lang: 'Alarmanlage löst gleich aus' }]);
	});
	it('zwei an einer Gruppe zählen nicht dreimal', () => {
		const RAUCH = { device_class: 'smoke' };
		const x = bauen({ 'binary_sensor.alle': z('on', 'Alle Rauchmelder', { ...RAUCH, entity_id: ['binary_sensor.a', 'binary_sensor.b'] }), 'binary_sensor.a': z('on', 'A', RAUCH), 'binary_sensor.b': z('off', 'B', RAUCH) });
		expect(x.ids).toEqual(['binary_sensor.a', 'binary_sensor.b']);
	});
	it('meldet er sich nicht, sagt Hus darüber nichts, auch Programmen nicht', () => {
		const x = melder('moisture', 'Wassersensor', 'unavailable');
		expect([x.satz, haus_json(x.haus).stumm]).toEqual(['Alles aus.', []]);
	});
});

describe('Sonnenschutz', () => {
	it('unterscheidet die Bauarten auch bei gleichem Namen und behält die Position und die eigene Beschriftung', () => {
		const klassen = ['curtain', 'blind', 'shade', 'shutter'];
		const ids = klassen.map((_, i) => `cover.a${i}`);
		const x = bauen(Object.fromEntries(ids.map((id, i) => [id, z('open', 'Süd', { device_class: klassen[i], current_position: 45 })])), ids.map((id) => e(id, 'wohnen')), { eigen: [w(ids[0], { name: 'Sofa' })] });
		const alle = ids.map((id) => x.da[id]);
		expect(alle.map((g) => [g.art, g.pos])).toEqual(klassen.map(() => ['rollladen', 45]));
		expect(alle[0].name).toBe('Sofa');
		expect(alle.map((g) => g.behang)).toEqual(['vorhang', 'jalousie', 'plissee', undefined]);
		const liste = x.plan.kandidaten;
		expect(liste.map((k) => eintrag_art(k).eins)).toEqual(['Vorhang', 'Jalousie', 'Plissee', 'Rollladen']);
		expect(nach_art(liste).flatMap((a) => a.l).map((g) => g.id).sort()).toEqual(ids);
		expect(rollladen_text(alle)).toBe('Sonnenschutz teils zu');
		expect(rollladen_text([alle[0], { ...alle[0], id: 'cover.b' }])).toBe('Vorhänge teils zu');
	});
	it('erhält ein ausdrücklich so genanntes Rollo und zeichnet einen als Tor eingerichteten Antrieb nicht als Vorhang', () => {
		const x = bauen({ 'cover.a': z('closed', 'Küche Rollo', { device_class: 'shade' }), 'cover.b': z('closed', 'Hof', { device_class: 'curtain' }) }, [e('cover.a', 'kueche'), e('cover.b', 'keller')], { eigen: [w('cover.b', { art: 'tor' })] });
		expect(x.da['cover.a'].behang).toBe('rollo');
		expect(x.da['cover.b'].art).toBe('tor');
		expect(x.da['cover.b'].behang).toBeUndefined();
		expect(x.plan.einlass('cover.b')).toBe(true);
	});
});

describe('Ein Tor mit eigenem Kontakt', () => {
	const tor = 'cover.hof';
	const kontakt = 'binary_sensor.hof';
	const haus = (motor: string, stand: string, funk = true, sichtbar = false) => bauen({
		[tor]: z(motor, 'Hoftor', { device_class: 'gate', assumed_state: funk }),
		[kontakt]: z(stand, 'Hofkontakt', { device_class: 'garage_door' })
	}, [e(tor, 'keller'), e(kontakt, 'keller')], { eigen: [w(tor, { angaben: { torkontakt: kontakt } }), w(kontakt, { sichtbar })] }).haus;
	it('zählt nach dem Schließen am Handsender als zu, obwohl die letzte Fahrt in Hus aufging', () => {
		const h = haus('open', 'off');
		expect(h.geraete[tor].stand).toBe('zu');
		expect(haus_json(h)).toMatchObject({ alles_zu: true, offen: [], ungewiss: [] });
	});
	it('meldet nur das Tor, wenn der Kontakt auch selbst zu sehen ist', () => {
		const h = haus('closed', 'on', true, true);
		expect(haus_json(h)).toMatchObject({ alles_zu: false, offen: [{ id: tor }], ungewiss: [] });
	});
	it.each(['unavailable', 'unknown'])('übernimmt bei Kontaktstatus %s keine alte Vermutung des Motors', (stand) => {
		expect(haus_json(haus('open', stand))).toMatchObject({ alles_zu: null, offen: [] });
	});
	it.each([
		['Bewegungsmelder', { device_class: 'motion' }],
		['alter Kontakt', { device_class: 'door', last_seen: Math.floor(Date.now() / 1000) - 30 * 86400 }],
		['geschätzter Stand', { device_class: 'door', assumed_state: true }],
		['Gruppe mit geschätztem Stand', { device_class: 'door', entity_id: ['binary_sensor.fluegel'] }]
	] as const)('nimmt kein „zu“ von einem unzuverlässigen Kontakt an (%s)', (_, angaben) => {
		const x = bauen({
			[tor]: z('closed', 'Hoftor', { device_class: 'gate', assumed_state: true }),
			[kontakt]: z('off', 'Hofkontakt', angaben),
			'binary_sensor.fluegel': z('off', 'Flügel', { device_class: 'opening', assumed_state: true })
		}, [e(tor, 'keller'), e(kontakt, 'keller')], { eigen: [w(tor, { angaben: { torkontakt: kontakt } })] });
		expect(haus_json(x.haus).alles_zu).toBeNull();
	});
	it('kennt bei ausgefallenem Motor den Stand und meldet den fehlenden Antrieb', () => {
		const h = haus('unavailable', 'off');
		expect(h.geraete[tor]).toMatchObject({ stand: 'zu', antrieb_weg: true });
		expect(haus_json(h)).toMatchObject({ alles_zu: true, stumm: [{ id: tor }] });
	});
	it('eine echte Meldung „offen“ zählt auf beiden Seiten, auch in Fahrt', () => {
		for (const [motor, stand] of [['open', 'off'], ['closed', 'on'], ['opening', 'off'], ['closing', 'off']]) {
			expect(haus_json(haus(motor, stand, false)).alles_zu, motor).toBe(false);
		}
	});
});

it('eine feste Wahl für den Sonnenschutz hat Vorrang, auch im Geräteblatt. Sie macht kein Tor zum Rollladen', () => {
	const id = 'cover.a';
	const x = (klasse: string) => bauen({ [id]: z('open', 'Bad', { device_class: klasse }) }, [e(id, 'kueche')], { eigen: [w(id, { angaben: { behang: 'rollo' } })] });
	expect(x('shade').da[id].behang).toBe('rollo');
	expect(x('curtain').k(id)?.behang).toBe('rollo');
	expect(x('garage').da[id].art).toBe('tor');
	expect(x('garage').da[id].behang).toBeUndefined();
});
