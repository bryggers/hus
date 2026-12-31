/**
 * Türen, Tore und Schlösser in fremden Häusern: was Hus daraus macht, wenn Home Assistant keine Klasse nennt, den Stand nur annimmt oder
 * nicht sagt, was eine Szene tut. Jede Regel steht in docs/architektur.md. Wie es sich schaltet: tests/fremde_tueren.test.ts.
 */
import { describe, expect, it } from 'vitest';
import { LEER, nach_aussen, offene, type Haus } from '#lib/haus';
import { standsatz } from '#lib/jetzt';
import type { GeraetAbweichung } from '#lib/server/db/schema';
import { ablesen, bauplan, deuten, waehlbar, type Erkanntes, type HaZustand, type Register } from '#lib/server/ha/modell';
import { planen } from '#lib/server/plan';
import { rolllaeden, mitfahrende } from '#lib/vorab';

type Eintrag = Partial<Register['entities'][number]>;
type Entity = [state: string, attributes?: Record<string, unknown>, eintrag?: Eintrag & { raum?: string }];
type Eigene = Partial<Record<string, Partial<GeraetAbweichung>>>;
/** Ein Haus aus ein paar Zeilen. `eigene`: was in Hus eingestellt ist. `erkannt`: was es vom letzten Mal weiß. */
function bauen(entities: Record<string, Entity>, eigene: Eigene = {}, sprache = 'de', erkannt?: Erkanntes) {
	const register: Register = {
		sprache,
		bereiche: [{ area_id: 'garage', name: 'Garage' }, { area_id: 'bad', name: 'Bad' }, { area_id: 'flur', name: 'Flur' }],
		etagen: [],
		geraete: [],
		entities: Object.entries(entities).map(([entity_id, [, , e = {}]]) => ({ platform: 'mqtt', ...e, entity_id, area_id: e.raum === '' ? null : (e.raum ?? 'flur') }))
	};
	const karte = new Map<string, HaZustand>(Object.entries(entities).map(([id, [state, attributes = {}]]) => [id, { state, attributes, seit: 100 }]));
	const leer = { sichtbar: null, name: null, symbol: null, raum: null, art: null, rang: null, angaben: null };
	const plan = bauplan(register, karte, { geraete: new Map(Object.entries(eigene).map(([id, w]) => [id, { ...leer, id, ...w } as GeraetAbweichung])), raeume: new Map(), erkannt });
	const haus: Haus = { ...LEER, leitung: 'ja', etagen: plan.etagen, raeume: plan.raeume, geraete: Object.fromEntries([...plan.geraete.values()].map((d) => [d.id, ablesen(d, karte)])) };
	return { plan, haus, k: (id: string) => plan.kandidaten.find((x) => x.id === id), g: (id: string) => haus.geraete[id], satz: standsatz(haus).map((t) => t.text).join('') };
}

describe('Eine Szene', () => {
	const aus = (platform: string, attributes = {}): Entity => ['2026-12-20T18:00:00+00:00', { friendly_name: 'Garage auf', ...attributes }, { platform }];
	it('aus einer fremden Integration steht nicht von selbst da: Was sie tut, sagt Home Assistant nicht', () => {
		for (const platform of ['tuya', 'smartthings', 'overkiz', 'velux', 'fibaro', 'mqtt']) {
			const x = bauen({ 'scene.x': aus(platform) });
			expect([x.g('scene.x'), x.plan.einlass('scene.x')], platform).toEqual([undefined, true]);
			expect(x.k('scene.x'), platform).toMatchObject({ sichtbar: false, freigabe: true, vermutet: true });
		}
	});
	it('blendet sie jemand ein, fragt sie nach Face ID, bis jemand sagt, dass sie keine Tür öffnet', () => {
		const eins = bauen({ 'scene.x': aus('tuya') }, { 'scene.x': { sichtbar: true } });
		expect([eins.g('scene.x').freigabe, eins.plan.einlass('scene.x')]).toEqual([true, true]);
		const zwei = bauen({ 'scene.x': aus('tuya') }, { 'scene.x': { sichtbar: true, angaben: { freigabe: false } } });
		expect([zwei.g('scene.x').freigabe, zwei.plan.einlass('scene.x')]).toEqual([undefined, false]);
	});
	it('aus einer Integration, die nur Licht kennt, steht da wie immer', () => {
		for (const platform of ['hue', 'deconz', 'lutron_caseta', 'wled', 'lifx']) expect(bauen({ 'scene.x': aus(platform) }).g('scene.x'), platform).toEqual(expect.not.objectContaining({ freigabe: true }));
	});
	it('von Home Assistant selbst nennt ihre Mitglieder. Steckt ein Türöffner darin, fragt sie auch', () => {
		const mit = (...l: string[]) => bauen({ 'scene.x': aus('homeassistant', { entity_id: l }), 'switch.a': ['off', { friendly_name: 'Türöffner' }], 'switch.b': ['off', { friendly_name: 'Stehlampe' }], 'light.c': ['on'] }).plan;
		expect([mit('light.c').einlass('scene.x'), mit('light.c', 'switch.b').einlass('scene.x'), mit('light.c', 'switch.a').einlass('scene.x')]).toEqual([false, false, true]);
		expect(mit('light.c').geraete.has('scene.x')).toBe(true);
	});
	it('sagt, woran es liegt, auch wenn Hus das selbst gar nicht zeigt: Sonst fände niemand den Schalter', () => {
		const x = bauen({ 'scene.x': aus('homeassistant', { friendly_name: 'Heimkommen', entity_id: ['light.c', 'switch.g'] }), 'switch.g': ['off', { entity_id: ['switch.a'] }], 'switch.a': ['off', { friendly_name: 'Haustür' }, { raum: 'garage' }], 'light.c': ['on'] });
		expect([x.k('scene.x')!.darin, x.k('scene.x')!.freigabe, x.k('switch.a')!.darin]).toEqual([{ id: 'switch.a', name: 'Haustür', raum: 'garage' }, undefined, undefined]);
		const mit_stern = bauen({ 'scene.x': aus('homeassistant', { entity_id: ['switch.stern_haustur'] }), 'switch.stern_haustur': ['off', { friendly_name: 'Stern Haustür' }] });
		expect([mit_stern.k('scene.x')!.darin, mit_stern.plan.einlass('scene.x')]).toEqual([undefined, false]);
	});
	it('mit einem Schloss darin bleibt geschützt, auch wenn jemand das Gegenteil sagt', () => {
		const x = bauen({ 'scene.x': aus('homeassistant', { entity_id: ['lock.a'] }), 'lock.a': ['locked'] }, { 'scene.x': { angaben: { freigabe: false } } });
		expect(x.plan.einlass('scene.x')).toBe(true);
	});
});

describe('Ein Schalter, der nach Türöffner klingt,', () => {
	const x = (name: string, eigen: Partial<GeraetAbweichung> = {}, sprache = 'de') => bauen({ 'switch.kanal_1': ['off', { friendly_name: name }] }, { 'switch.kanal_1': { sichtbar: true, ...eigen } }, sprache);
	it('geht nur mit Face ID, abwählbar', () => {
		expect([x('Türöffner').g('switch.kanal_1').freigabe, x('Summer').g('switch.kanal_1').freigabe, x('Kaffeemaschine').g('switch.kanal_1').freigabe]).toEqual([true, true, undefined]);
		expect(x('Türöffner', { angaben: { freigabe: false } }).plan.einlass('switch.kanal_1')).toBe(false);
	});
	it('auch, wenn die Kennung vom Treppenlicht am selben Relais stammt', () => expect(bauen({ 'switch.treppenlicht_2': ['off', { friendly_name: 'Türöffner' }] }).plan.einlass('switch.treppenlicht_2')).toBe(true));
	it('auch, wenn vor „Haustür“ nur der Raum steht', () => expect(x('Flur Haustür').plan.einlass('switch.kanal_1')).toBe(true));
	it('auch, wenn erst jemand in Hus ihn so nennt', () => expect(x('Kanal 1', { name: 'Türöffner' }).plan.einlass('switch.kanal_1')).toBe(true));
	it('In einem englischen Haus ist „Summer“ keiner', () => expect([x('Summer', {}, 'en').plan.einlass('switch.kanal_1'), x('Door Opener', {}, 'en').plan.einlass('switch.kanal_1')]).toEqual([false, true]));
	it('Lässt ihn jemand in Home Assistant als Licht anzeigen, ist er keiner, egal, wie er heißt. Als Schloss oder Tor schon', () => {
		const als = (neu: string, name: string, erkannt?: Erkanntes, mehr: Entity[2] = {}) => bauen({ 'switch.a': ['off', { friendly_name: name }, { hidden_by: 'integration' }], [neu]: ['off', { friendly_name: name }, { platform: 'switch_as_x', steht_fuer: 'switch.a', ...mehr }], 'scene.x': ['x', { entity_id: ['switch.a'] }, { platform: 'homeassistant' }] }, {}, 'de', erkannt).plan;
		expect([als('light.a', 'Garagentoröffner'), als('fan.a', 'Garagentoröffner'), als('light.a', 'Relais 3', new Map([['switch.a', 'schalter:']]))].map((p) => [p.einlass('switch.a'), p.einlass('scene.x')])).toEqual(Array(3).fill([false, false]));
		expect([als('lock.a', 'Relais 3'), als('cover.a', 'Hoftor'), als('cover.a', 'Rollladen')].map((p) => [p.einlass('switch.a'), p.einlass('scene.x')])).toEqual([[true, true], [true, true], [false, false]]);
		// Ist das Licht dort ausgeschaltet, bleibt nur der Schalter, und der heißt wie ein Türöffner.
		expect(als('light.a', 'Garagentoröffner', undefined, { disabled_by: 'user' }).einlass('switch.a')).toBe(true);
	});
	it('Steht „Nur mit Face ID“ an ihm, gilt das auch für das Licht, den Antrieb und den Ventilator, als die Home Assistant ihn anzeigt', () => {
		const als = (neu: string, freigabe: boolean | undefined) => bauen({ 'switch.a': ['off', { friendly_name: 'Relais 3' }, { hidden_by: 'integration' }], [neu]: ['off', { friendly_name: 'Relais 3' }, { platform: 'switch_as_x', steht_fuer: 'switch.a' }], 'light.alle': ['off', { entity_id: [neu], friendly_name: 'Alle' }] }, freigabe === undefined ? {} : { 'switch.a': { angaben: { freigabe } } });
		for (const [neu, art] of [['light.a', 'schalter'], ['cover.a', 'tor'], ['fan.a', 'schalter']] as const) {
			const x = als(neu, true);
			expect([x.plan.einlass(neu), x.plan.einlass('light.alle'), x.k(neu)!.art], neu).toEqual([true, true, art]);
		}
		// Im Blatt steht, an wem es liegt.
		expect(als('light.a', true).k('light.a')!.darin).toEqual({ id: 'switch.a', name: 'Relais 3', raum: 'flur' });
		expect(als('cover.a', true).k('cover.a')!.antrieb).toMatchObject({ ist: 'tor', weil: 'schalter' });
		for (const aus of [false, undefined]) expect([als('light.a', aus).plan.einlass('light.a'), als('light.a', aus).k('light.a')!.art, als('cover.a', aus).k('cover.a')!.art]).toEqual([false, 'licht', 'rollladen']);
	});
	it('Auch ein Taster ist einer, wenn er so heißt. Hus zeigt keinen, aber ein Skript drückt ihn vielleicht', () => {
		const x = bauen({
			'button.ring_open_door': ['unknown', { friendly_name: 'Sprechanlage Tür öffnen' }, { platform: 'ring' }],
			'input_button.tor': ['unknown', { friendly_name: 'Hoftor' }],
			'button.relais': ['unknown', { friendly_name: 'Sprechanlage Neustart' }],
			'button.spuelmaschine': ['unknown', { friendly_name: 'Spülmaschine Tür öffnen' }, { platform: 'home_connect' }]
		});
		expect(['button.ring_open_door', 'input_button.tor', 'button.relais', 'button.spuelmaschine'].map((id) => x.plan.einlass(id))).toEqual([true, true, false, false]);
		expect([Object.keys(x.haus.geraete), x.plan.kandidaten]).toEqual([[], []]);
		expect(bauen({ 'button.ring_open_door': ['unknown', { friendly_name: 'Diele 3' }] }, {}, 'de', new Map([['button.ring_open_door', 'schalter:']])).plan.einlass('button.ring_open_door'), 'auch, wenn er inzwischen anders heißt').toBe(true);
	});
	it('Ein Skript fragt weiter nur, wenn es jemand einstellt', () => expect(bauen({ 'script.haustuer_oeffnen': ['off', { friendly_name: 'Haustür öffnen' }] }, { 'script.haustuer_oeffnen': { sichtbar: true } }).plan.einlass('script.haustuer_oeffnen')).toBe(false));
});

describe('Ein Antrieb', () => {
	const offen = (name: string, klasse?: string, e: Entity[2] = {}): Entity => ['open', { friendly_name: name, ...(klasse ? { device_class: klasse } : {}) }, e];
	it('ohne Klasse oder als Rollladen am Relais ist ein Tor, wenn er so heißt. Dann zählt er für „Alles zu“, und kein Raum öffnet ihn', () => {
		const x = bauen({ 'cover.a': offen('Garagentor', undefined, { raum: 'garage' }), 'cover.b': offen('Hoftor', 'shutter', { raum: 'garage', platform: 'shelly' }), 'cover.c': offen('Rollladen', 'shutter', { raum: 'garage' }) });
		expect(['a', 'b', 'c'].map((y) => x.g(`cover.${y}`).art)).toEqual(['tor', 'tor', 'rollladen']);
		expect([x.plan.einlass('cover.a'), x.plan.einlass('cover.b'), x.plan.einlass('cover.c')]).toEqual([true, true, false]);
		expect(rolllaeden(x.haus, { id: 'raum:garage', was: 'pos' }).map((g) => g.id)).toEqual(['cover.c']);
		expect(x.satz).toContain('offen');
	});
	it('in der Garage ohne Klasse ist ein Tor, im Bad ein Rollladen', () => {
		const x = bauen({ 'cover.a': offen('Kanal 1', undefined, { raum: 'garage' }), 'cover.b': offen('Kanal 1', undefined, { raum: 'bad' }) });
		expect([x.g('cover.a').art, x.g('cover.b').art]).toEqual(['tor', 'rollladen']);
		expect(x.k('cover.a')!.antrieb).toMatchObject({ ist: 'tor', weil: 'garage' });
	});
	it('der Bereich vor der Kennung zählt nicht zum Namen, so nennt Home Assistant alles darin', () => {
		const x = bauen({ 'cover.garage_kanal_1': offen('Kanal 1', undefined, { raum: 'garage' }), 'cover.garage_kanal_2': offen('Kanal 2', 'shutter', { raum: 'garage', platform: 'overkiz' }) });
		expect([x.k('cover.garage_kanal_1')!.antrieb!.weil, x.g('cover.garage_kanal_2').art]).toEqual(['garage', 'rollladen']);
	});
	it('ist, was jemand in Hus sagt, auch wenn Hus etwas anderes sieht', () => {
		const x = (eigen: Partial<GeraetAbweichung>) => bauen({ 'cover.a': offen('Garagentor') }, { 'cover.a': eigen }).g('cover.a');
		expect([x({}), x({ art: 'rollladen' }), x({ art: 'markise' }), x({ art: 'tor', angaben: { form: 'fenster' } })].map((g) => [g.art, g.form])).toEqual([['tor', undefined], ['rollladen', undefined], ['markise', undefined], ['tor', 'fenster']]);
	});
	it('den Home Assistant selbst Tor nennt, bleibt eins', () => {
		for (const klasse of ['garage', 'gate', 'door']) for (const art of ['rollladen', 'markise']) expect(bauen({ 'cover.a': offen('Rollladen', klasse) }, { 'cover.a': { art } }).g('cover.a').art, `${klasse}, ${art}`).toBe('tor');
	});
	it('in einer Gruppe: Ein klarer Name macht aus ihr ein Tor und aus allem darin, ein Raum allein nicht', () => {
		const x = (name: string) => bauen({ 'cover.g': ['open', { friendly_name: name, entity_id: ['cover.a'] }, { raum: 'garage' }], 'cover.a': offen('Links', 'shutter', { raum: 'garage' }) }).plan;
		expect([x('Hoftor').einlass('cover.a'), x('Garage').einlass('cover.a')]).toEqual([true, false]);
	});
});

describe('Tore und Öffner mit fremdsprachigen Namen', () => {
	it('schützt ein Tor auch allein wegen der Kennung und lässt es bei den Rollläden aus', () => {
		const id = 'cover.flur_portail_2';
		const x = bauen({ [id]: ['closed', { friendly_name: 'Kanal 2', device_class: 'shutter' }], 'cover.r': ['closed', { friendly_name: 'Volet roulant' }] });
		expect(x.plan.einlass(id)).toBe(true);
		expect(planen(x.haus, 'alles', { id, was: 'auf' }).freigabe).toBe(true);
		expect(() => planen(x.haus, 'kind', { id, was: 'auf' })).toThrow('Das dürfen nur die Erwachsenen');
		expect(planen(x.haus, 'kind', { id: 'haus', was: 'pos', wert: 100 }).rufe.flatMap((r) => r.ziel)).toEqual(['cover.r']);
	});
	it('schützt den Öffner auch in einer Szene, bis jemand die Freigabe am Öffner ausschaltet', () => {
		const id = 'switch.dorapner';
		const entities: Record<string, Entity> = { [id]: ['off'], 'scene.a': ['x', { entity_id: [id] }, { platform: 'homeassistant' }] };
		const x = bauen(entities, { [id]: { sichtbar: true } });
		expect(planen(x.haus, 'alles', { id, was: 'an' }).freigabe).toBe(true);
		expect(x.plan.einlass('scene.a')).toBe(true);
		expect(bauen(entities, { [id]: { angaben: { freigabe: false } } }).plan.einlass('scene.a')).toBe(false);
	});
	it('zählt „Garageport“ für „Alles zu“, außer jemand hat den Antrieb als Rollladen eingestellt', () => {
		const id = 'cover.a';
		const entities: Record<string, Entity> = { [id]: ['open', { friendly_name: 'Garageport' }] };
		expect(offene(bauen(entities).haus).map((g) => g.id)).toEqual([id]);
		const x = bauen(entities, { [id]: { art: 'rollladen' } });
		expect([x.g(id).art, x.plan.einlass(id)]).toEqual(['rollladen', false]);
	});
});

describe('Was Hus einmal nur am Namen oder am Raum gesehen hat,', () => {
	const cover = (name: string, klasse?: string, platform = 'mqtt', raum = 'flur'): Entity => ['open', { friendly_name: name, ...(klasse ? { device_class: klasse } : {}) }, { platform, raum }];
	/** Erst so, dann heißt es anders. */
	const danach = (id: string, vorher: Entity, nachher: Entity, eigen?: Partial<GeraetAbweichung>) => bauen({ [id]: nachher }, eigen ? { [id]: eigen } : {}, 'de', bauen({ [id]: vorher }).plan.erkannt);
	it('bleibt ein Tor, wenn es in Home Assistant nur anders heißt oder woanders hängt', () => {
		for (const [vorher, nachher] of [[cover('Hoftor Süd', 'shutter', 'shelly'), cover('Süd', 'shutter', 'shelly')], [cover('Hoftor Nord'), cover('Nord')], [cover('Hoftor', 'shutter', 'overkiz'), cover('Hof', 'shutter', 'overkiz')], [cover('Kanal 1', undefined, 'mqtt', 'garage'), cover('Kanal 1', undefined, 'mqtt', 'bad')]] as const) {
			const x = danach('cover.a', vorher, nachher);
			expect([x.g('cover.a').art, x.plan.einlass('cover.a'), x.k('cover.a')!.antrieb], String(nachher[1]!.friendly_name)).toMatchObject(['tor', true, { ist: 'tor', weil: 'frueher' }]);
			// Auch beim übernächsten Mal.
			expect(bauen({ 'cover.a': nachher }, {}, 'de', x.plan.erkannt).g('cover.a').art).toBe('tor');
		}
	});
	it('so auch ein Fenster und eine Markise: Die führe sonst bei Sturm mit den Rollläden aus', () => {
		expect([danach('cover.a', cover('Dachfenster'), cover('Bad Süd')).g('cover.a'), danach('cover.a', cover('Markise'), cover('Terrasse')).g('cover.a')]).toMatchObject([{ art: 'tor', form: 'fenster' }, { art: 'markise' }]);
	});
	it('auch, wenn Home Assistant es selbst Fenster oder Markise nannte und dort auf einmal nichts mehr steht. Um Tore kümmert sich umbenannt.ts', () => {
		const x = danach('cover.a', cover('Velux 3', 'window'), cover('Velux 3'));
		expect([x.g('cover.a'), x.plan.einlass('cover.a'), x.k('cover.a')!.antrieb]).toMatchObject([{ art: 'tor', form: 'fenster' }, true, { ist: 'fenster', weil: 'frueher' }]);
		expect([danach('cover.a', cover('Süd', 'awning'), cover('Süd')), danach('cover.a', cover('Velux 3', 'window'), cover('Velux 3', 'shutter'))].map((y) => y.g('cover.a').art)).toEqual(['markise', 'rollladen']);
	});
	it('bis Home Assistant eine Klasse nennt, die etwas sagt, oder jemand in Hus etwas anderes einstellt', () => {
		expect(danach('cover.a', cover('Kanal 1', undefined, 'overkiz', 'garage'), cover('Kanal 1', 'shutter', 'overkiz', 'garage')).g('cover.a').art).toBe('rollladen');
		expect(danach('cover.a', cover('Hoftor'), cover('Süd', 'shutter', 'shelly')).g('cover.a').art, 'Am Shelly sagt sie nichts').toBe('tor');
		const x = danach('cover.a', cover('Hoftor'), cover('Süd'), { art: 'rollladen' });
		expect([x.g('cover.a').art, x.plan.erkannt.has('cover.a')]).toEqual(['rollladen', false]);
	});
	it('Ein Schalter, der einmal „Türöffner“ hieß, fragt weiter, auch in einer Szene', () => {
		const [vorher, nachher]: Entity[] = [['off', { friendly_name: 'Türöffner' }], ['off', { friendly_name: 'Relais 9' }]];
		const x = danach('switch.a', vorher, nachher);
		expect([x.plan.einlass('switch.a'), x.k('switch.a')]).toMatchObject([true, { freigabe: true, vermutet: true, frueher: true }]);
		const aus = danach('switch.a', vorher, nachher, { angaben: { freigabe: false } });
		expect([aus.plan.einlass('switch.a'), aus.plan.erkannt.has('switch.a')]).toEqual([false, false]);
	});
	it('Fehlt es in Home Assistant gerade, vergisst Hus es nicht. Was Home Assistant selbst Tor nennt, braucht niemand zu merken', () => {
		const alt = bauen({ 'cover.a': cover('Hoftor') }).plan.erkannt;
		expect([[...alt], [...bauen({}, {}, 'de', alt).plan.erkannt], [...bauen({ 'cover.b': cover('Hoftor', 'gate'), 'cover.c': cover('Küche'), 'switch.d': ['off', { friendly_name: 'Lampe' }] }).plan.erkannt]]).toEqual([[['cover.a', 'tor:']], [['cover.a', 'tor:']], []]);
	});
});

describe('Ein Fenster mit Antrieb', () => {
	const velux = (state: string, name = 'Dachfenster', platform = 'velux'): Entity => [state, { friendly_name: name, device_class: 'window', current_position: state === 'closed' ? 0 : 100 }, { platform, raum: 'bad' }];
	it('öffnet nur mit Freigabe, zählt für „Alles zu“ und fährt nie mit den Rollläden mit', () => {
		const x = bauen({ 'cover.d': velux('open'), 'cover.r': ['open', { friendly_name: 'Rollladen', device_class: 'shutter' }, { raum: 'bad' }] });
		expect(x.g('cover.d')).toMatchObject({ art: 'tor', form: 'fenster', symbol: 'fenster-zu', stand: 'offen' });
		expect(x.plan.einlass('cover.d')).toBe(true);
		for (const id of ['haus', 'raum:bad']) expect(mitfahrende(x.haus, { id, was: 'pos', wert: 0 }).map((g) => g.id), id).toEqual(['cover.r']);
		expect([x.satz, bauen({ 'cover.d': velux('closed') }).satz]).toEqual(['Dachfenster Bad offen, alles aus.', 'Alles zu, alles aus.']);
	});
	it('darf auch „Nur melden, wenn alle weg sind“, wie jedes andere Fenster. Ein Tor nicht', () => {
		const x = (id: string, e: Entity) => bauen({ [id]: e, 'person.a': ['home', { friendly_name: 'Anna' }] }, { [id]: { angaben: { nur_weg: true } } });
		expect([x('cover.d', velux('open')).satz, x('cover.d', velux('open')).g('cover.d').nur_weg]).toEqual(['Einer zu Hause. Alles aus.', true]);
		expect(x('cover.t', ['open', { friendly_name: 'Hoftor', device_class: 'gate' }]).satz).toBe('Einer zu Hause. Hoftor offen, alles aus.');
	});
	it('ist bei Z-Wave und Somfy MyLink meist ein Rollladen, außer der Name sagt Fenster', () => {
		for (const platform of ['zwave_js', 'somfy_mylink']) expect([bauen({ 'cover.d': velux('open', 'Links', platform) }).g('cover.d').art, bauen({ 'cover.d': velux('open', 'Dachfenster', platform) }).g('cover.d').art], platform).toEqual(['rollladen', 'tor']);
	});
});

it('Eine Markise ist für sich: Sie fährt nie mit den Rollläden und zählt nicht für „Alles zu“', () => {
	const x = bauen({ 'cover.m': ['open', { friendly_name: 'Markise', device_class: 'awning', current_position: 100 }], 'cover.r': ['open', { friendly_name: 'Rollladen', device_class: 'shutter' }] });
	expect([x.g('cover.m').art, x.g('cover.m').symbol, x.g('cover.m').pos]).toEqual(['markise', 'markise', 100]);
	for (const id of ['haus', 'raum:flur']) expect(mitfahrende(x.haus, { id, was: 'pos', wert: 0 }).map((g) => g.id)).toEqual(['cover.r']);
	expect([nach_aussen(x.haus), x.satz]).toEqual([[], 'Alles aus.']);
	// War sie davor als Rollladen vor einer Tür eingetragen, fährt sie trotzdem ein, auch wenn die offen steht.
	const tuer = { 'cover.m': ['open', { friendly_name: 'Markise', device_class: 'awning', current_position: 100 }] as Entity, 'binary_sensor.t': ['on', { device_class: 'door' }] as Entity };
	expect(bauen(tuer, { 'cover.m': { angaben: { tuer: 'binary_sensor.t' } } }).g('cover.m')).toEqual(expect.not.objectContaining({ kontakt: expect.anything() }));
});

describe('Ein Kontakt, dem die Klasse fehlt,', () => {
	const kontakt = (state: string, name: string, e: Entity[2] = {}): Entity => [state, { friendly_name: name }, { platform: 'knx', ...e }];
	it('steht zur Wahl, aber nicht von selbst da. Klingt er nach Tür oder Fenster, steht das dabei', () => {
		const x = bauen({ 'binary_sensor.a': kontakt('on', 'Haustür'), 'binary_sensor.b': kontakt('on', 'Fenster Bad'), 'binary_sensor.c': kontakt('on', 'KNX 17') });
		expect(['a', 'b', 'c'].map((y) => x.k(`binary_sensor.${y}`))).toMatchObject([{ art: 'oeffnung', sichtbar: false, ohne_klasse: 'tuer' }, { ohne_klasse: 'fenster', form: 'fenster' }, { ohne_klasse: true }]);
		expect(Object.keys(x.haus.geraete)).toEqual([]);
	});
	it('zählt, sobald ihn jemand zeigt', () => {
		const x = bauen({ 'binary_sensor.a': kontakt('on', 'Haustür') }, { 'binary_sensor.a': { sichtbar: true, art: 'oeffnung' } });
		expect([x.g('binary_sensor.a').stand, x.satz]).toEqual(['offen', 'Haustür offen, alles aus.']);
	});
	it('fehlt in der Wahl, wenn Home Assistant ihn zur Diagnose zählt oder ausblendet', () => {
		for (const e of [{ entity_category: 'diagnostic' }, { hidden_by: 'user' }, { platform: 'hus' }]) expect(bauen({ 'binary_sensor.a': kontakt('on', 'Haustür', e) }).k('binary_sensor.a'), JSON.stringify(e)).toBeUndefined();
	});
	it('Ein Griff mit eigenen Worten steht auch zur Wahl, und „tilt“ heißt gekippt', () => {
		const x = (state: string) => bauen({ 'sensor.griff': [state, { friendly_name: 'Fenstergriff Bad' }, { platform: 'enocean' }] }, { 'sensor.griff': { sichtbar: true, art: 'oeffnung' } });
		expect([x('tilt').g('sensor.griff').stand, x('open').g('sensor.griff').stand, x('closed').g('sensor.griff').stand, x('unavailable').g('sensor.griff').weg]).toEqual(['gekippt', 'offen', 'zu', true]);
		expect(bauen({ 'sensor.griff': ['tilt', {}] }).k('sensor.griff')).toMatchObject({ art: 'oeffnung', sichtbar: false });
		expect([waehlbar('sensor.x', { state: '21.4', attributes: {}, seit: 0 }), waehlbar('binary_sensor.x', { state: 'on', attributes: { device_class: 'motion' }, seit: 0 })]).toEqual([null, null]);
		// Nennt er seine Stellungen, ist er ohnehin einer, auch mit diesem Wort.
		expect(bauen({ 'sensor.griff': ['tilt', { options: ['open', 'tilt', 'closed'] }] }).g('sensor.griff')).toMatchObject({ art: 'oeffnung', stand: 'gekippt' });
	});
	it('Führt eine Tür wohl nur ins Nebenzimmer, will Hus es wissen, bis jemand antwortet', () => {
		const x = (innen?: boolean) => bauen({ 'binary_sensor.a': ['off', { friendly_name: 'Badtür', device_class: 'door' }] }, innen === undefined ? {} : { 'binary_sensor.a': { angaben: { innen } } }).k('binary_sensor.a')!.wohl_innen;
		expect([x(), x(true), x(false)]).toEqual([true, undefined, undefined]);
	});
});

describe('Nimmt Home Assistant den Stand nur an,', () => {
	const tor = (state: string, mehr = {}) => bauen({ 'cover.h': [state, { friendly_name: 'Hoftor', device_class: 'gate', assumed_state: true, ...mehr }] });
	it('ist ein Tor nie zu, und niemand sagt „Alles zu“', () => {
		expect([tor('closed'), tor('open'), tor('unknown')].map((x) => [x.g('cover.h').stand, x.g('cover.h').vermutet, x.g('cover.h').weg])).toEqual([[null, 'zu', false], ['offen', 'offen', false], [null, 'unbekannt', false]]);
		expect(tor('closed').satz).toBe('Alles aus. Hoftor unbekannt.');
	});
	it('gilt ein Schloss nie als abgeschlossen', () => expect(['locked', 'unlocked'].map((s) => bauen({ 'lock.a': [s, { assumed_state: true }] }).g('lock.a')).map((g) => [g.zu, g.vermutet])).toEqual([[null, 'zu'], [false, 'offen']]));
	it('„unknown“ ohne diesen Hinweis heißt dasselbe: So steht ein Tor ohne Kontakt dort für immer', () => {
		const x = bauen({ 'cover.h': ['unknown', { friendly_name: 'Hoftor', device_class: 'gate' }] });
		expect([x.g('cover.h'), x.satz]).toMatchObject([{ stand: null, vermutet: 'unbekannt', weg: false }, 'Alles aus. Hoftor unbekannt.']);
		expect(bauen({ 'lock.a': ['unknown'] }).g('lock.a'), 'Ein Schloss sagt es sonst immer').toMatchObject({ weg: true });
	});
	it('meldet sich ein Gerät gar nicht mehr, ist das etwas anderes', () => expect(tor('unavailable').g('cover.h')).toMatchObject({ weg: true, stand: null }));
	it('Eine Gruppe ist nur zu, wenn es von jedem Flügel jemand weiß', () => {
		const x = (links: string, rechts: string) => bauen({ 'cover.g': ['closed', { device_class: 'gate', entity_id: ['cover.l', 'cover.r'] }], 'cover.l': [links, { device_class: 'gate', assumed_state: true }, { hidden_by: 'user' }], 'cover.r': [rechts, { device_class: 'gate' }, { hidden_by: 'user' }] }).g('cover.g');
		expect([x('closed', 'closed'), x('closed', 'open'), x('unknown', 'closed'), x('closed', 'unavailable'), x('unknown', 'unknown')].map((g) => [g.stand, g.vermutet, g.weg])).toEqual([[null, 'zu', false], ['offen', 'offen', false], [null, 'unbekannt', false], [null, undefined, true], [null, 'unbekannt', false]]);
	});
});

describe('Ein Rollladen, der sich nicht zurückmeldet,', () => {
	const x = (state: string, mehr = {}) => bauen({ 'cover.r': [state, { friendly_name: 'Rollladen', device_class: 'shutter', ...mehr }] }).g('cover.r');
	it('ist nicht weg, nur sein Stand ist unbekannt', () => {
		expect(x('unknown')).toMatchObject({ weg: false, pos: null });
		expect([x('unavailable').weg, x('closed', { assumed_state: true })]).toMatchObject([true, { weg: false, pos: null, vermutet: 'zu' }]);
	});
	it('was er nicht kann, steht dabei. Nennt Home Assistant nichts, gilt er als vollständig', () => {
		expect([x('open'), x('open', { supported_features: 15 }), x('open', { supported_features: 11 }), x('open', { supported_features: 3 })].map((g) => [g.ohne_stellung, g.ohne_stopp])).toEqual([[undefined, undefined], [undefined, undefined], [true, undefined], [true, true]]);
	});
});

describe('Ein Schloss', () => {
	const nuki = (mehr: Record<string, Entity> = {}, eigen: Eigene = {}) => bauen({ 'lock.h': ['locked', { friendly_name: 'Haustür' }, { device_id: 'd' }], 'binary_sensor.h': ['on', { friendly_name: 'Haustür Türsensor', device_class: 'door' }, { device_id: 'd' }], ...mehr }, eigen);
	it('nimmt den Türkontakt am selben Gerät: Steht die Tür offen, ist es nicht abgeschlossen', () => {
		const x = nuki();
		expect([x.g('lock.h').tuer, x.g('lock.h').kontakt]).toMatchObject(['binary_sensor.h', { stand: 'offen' }]);
		expect(x.k('lock.h')!.tuer).toBe('binary_sensor.h');
		// „Haustür Türsensor offen“ sagt niemand. Die Tür heißt wie ihr Schloss, solange ihr niemand einen Namen gibt.
		expect([x.satz, x.g('binary_sensor.h').lang, x.k('binary_sensor.h')!.ha_name]).toEqual(['Haustür offen, alles aus.', 'Haustür', 'Haustür Türsensor']);
		expect([nuki({}, { 'lock.h': { name: 'Eingang' } }).g('binary_sensor.h').name, nuki({}, { 'binary_sensor.h': { name: 'Tür vorn' } }).g('binary_sensor.h').name]).toEqual(['Eingang', 'Tür vorn']);
	});
	it('nicht, wenn jemand keine will oder eine andere eingestellt hat, und nicht, wenn dort zwei hängen', () => {
		expect(nuki({}, { 'lock.h': { angaben: { tuer: false } } }).g('lock.h').tuer).toBeUndefined();
		expect(nuki({}, { 'lock.h': { angaben: { tuer: false } } }).k('lock.h')!.tuer).toBe(false);
		expect(nuki({}, { 'lock.h': { angaben: { tuer: 'binary_sensor.x' } } }).g('lock.h').tuer).toBe('binary_sensor.x');
		expect(nuki({ 'binary_sensor.i': ['off', { device_class: 'door' }, { device_id: 'd' }] }).g('lock.h').tuer).toBeUndefined();
		expect(nuki({ 'lock.i': ['locked', {}, { device_id: 'd' }] }).g('lock.h').tuer).toBeUndefined();
	});
	it('Heißt es selbst nach Schloss, heißt die Tür nicht so: „Haustürschloss offen“ klänge, als wäre nicht abgeschlossen', () => {
		const x = (schloss: string, eigen: Eigene = {}) => bauen({ 'lock.h': ['locked', { friendly_name: schloss }, { device_id: 'd' }], 'binary_sensor.h': ['on', { friendly_name: `${schloss} Türsensor`, device_class: 'door' }, { device_id: 'd' }] }, eigen).satz;
		expect(['Haustürschloss', 'Haustür Schloss', 'Haustür Nuki', 'Front Door Lock', 'Smart Lock', 'Flur Smart Lock', 'Nuki 3.0 Pro', 'Haustür'].map((n) => x(n))).toEqual(['Haustür offen, alles aus.', 'Haustür offen, alles aus.', 'Haustür offen, alles aus.', 'Front Door Flur offen, alles aus.', ...Array(3).fill('Tür Flur offen, alles aus.'), 'Haustür offen, alles aus.']);
		expect(x('Haustürschloss', { 'binary_sensor.h': { sichtbar: false } }), 'Auch, wenn nur das Schloss sie noch kennt').toBe('Haustür offen, alles aus.');
	});
	it('in einer Gruppe: Nimmt Home Assistant einen der Riegel nur an, gilt auch sie nie als abgeschlossen. An der Gruppe selbst sagt es das nicht', () => {
		const x = (gruppe: string, oben: string, mehr = {}) => bauen({ 'lock.g': [gruppe, { friendly_name: 'Haustür', entity_id: ['lock.o', 'lock.u'] }, { platform: 'group' }], 'lock.o': [oben, { assumed_state: true, ...mehr }, { hidden_by: 'user' }], 'lock.u': ['locked', {}, { hidden_by: 'user' }] }).g('lock.g');
		expect([x('locked', 'locked'), x('unlocked', 'unlocked'), x('locked', 'locked', { assumed_state: false })].map((g) => [g.zu, g.vermutet])).toEqual([[null, 'zu'], [false, 'offen'], [true, undefined]]);
	});
	it('in einer Gruppe zieht nur die Falle, wenn jedes darin es kann. Die Gruppe behauptet es immer', () => {
		const x = (unten: number) => bauen({ 'lock.g': ['locked', { supported_features: 1, entity_id: ['lock.o', 'lock.u'] }, { platform: 'group' }], 'lock.o': ['locked', { supported_features: 1 }, { hidden_by: 'user' }], 'lock.u': ['locked', { supported_features: unten }, { hidden_by: 'user' }] }).g('lock.g').falle;
		expect([x(1), x(0)]).toEqual([true, undefined]);
	});
	it('die Tür zählt auch, wenn ihr Kontakt ausgeblendet ist', () => {
		const x = nuki({}, { 'binary_sensor.h': { sichtbar: false } });
		expect([offene(x.haus).map((g) => g.lang), x.satz]).toEqual([['Haustür'], 'Haustür offen, alles aus.']);
	});
	it('mit gezogener Falle geht die Tür auf, auch wenn kein Kontakt es sagt', () => {
		const x = (state: string) => bauen({ 'lock.h': [state, { friendly_name: 'Haustür', supported_features: 1 }] });
		expect([x('open').g('lock.h'), x('open').satz, x('unlocked').satz]).toMatchObject([{ zu: false, gezogen: true, falle: true }, 'Haustür offen, alles aus.', 'Alles aus.']);
	});
	it('sagt, wenn ihm in Home Assistant der Standardcode fehlt', () => {
		const x = (attributes: object, e: Eintrag) => bauen({ 'lock.h': ['locked', { ...attributes }, e] }).g('lock.h').code_fehlt;
		const pin = { code_format: '^\\d{4}$' };
		expect([x(pin, { ohne_code: true }), x(pin, {}), x({}, { ohne_code: true })]).toEqual([true, undefined, undefined]);
	});
	it('eines Autos, einer Wallbox oder einer Katzenklappe ist keins am Haus. Zeigen lässt es sich trotzdem', () => {
		for (const platform of ['teslemetry', 'wallbox', 'surepetcare', 'keba', 'volvo']) {
			const x = (eigen: Eigene = {}) => bauen({ 'lock.x': ['unlocked', {}, { platform, raum: '' }], 'binary_sensor.x': ['on', { device_class: 'door' }, { platform, raum: '' }] }, eigen);
			expect([Object.keys(x().haus.geraete), x().k('lock.x')!.sichtbar, x({ 'lock.x': { sichtbar: true } }).g('lock.x').art], platform).toEqual([[], false, 'schloss']);
		}
	});
});

it('Ein Zustand, den Hus nicht versteht, ist nie „zu“', () => {
	const d = { id: 'x.y', name: 'X', lang: 'X', raum: null, symbol: '', rang: 1 };
	for (const art of ['oeffnung', 'tor', 'schloss'] as const) for (const state of ['', 'geschlossen', 'unknown', 'unavailable', 'jammed', 'opening']) {
		const g = deuten({ ...d, art }, { state, attributes: { assumed_state: true }, seit: 0 });
		expect([g.stand === 'zu', g.zu === true], `${art} ${state}`).toEqual([false, false]);
	}
});

describe('Ein Antrieb ohne Klasse ist in der Garage ein Tor, und was eine Garage ist, sagt dieselbe Regel wie im Grundriss:', () => {
	const im = (name: string, icon: string | null, mehr: Partial<Parameters<typeof bauplan>[2]> = {}) => {
		const register: Register = { bereiche: [{ area_id: 'x', name, icon }], etagen: [], geraete: [], entities: [{ entity_id: 'cover.kanal_1', area_id: 'x', platform: 'esphome' }, { entity_id: 'binary_sensor.t', area_id: 'x' }] };
		const zustaende = new Map<string, HaZustand>([['cover.kanal_1', { state: 'closed', attributes: { friendly_name: 'Kanal 1' }, seit: 1 }], ['binary_sensor.t', { state: 'off', attributes: { friendly_name: 'Tür', device_class: 'door' }, seit: 1 }]]);
		return bauplan(register, zustaende, { geraete: new Map(), raeume: new Map(), ...mehr });
	};
	const art = (...a: Parameters<typeof im>) => im(...a).geraete.get('cover.kanal_1')?.art;
	it('der Name, das Symbol in Home Assistant oder was jemand gewählt hat', () => {
		expect([art('Garage', null), art('Scheune', 'mdi:garage'), art('Remise', 'mdi:car-outline'), art('Scheune', null, { zimmer: { x: 'garage' } })]).toEqual(['tor', 'tor', 'tor', 'tor']);
		expect([art('Scheune', null), art('Scheune', 'mdi:carrot'), art('Scheune', 'mdi:cards-playing'), art('Küche', 'mdi:garage')]).toEqual(['rollladen', 'rollladen', 'rollladen', 'rollladen']);
		// Heißt sie so, bleibt das Tor eins, auch wenn sie im Grundriss längst ein Hobbyraum ist.
		expect(art('Garage', null, { zimmer: { x: 'wohnen' } })).toBe('tor');
	});
	it('und für „Ist das eine Innentür?“ genauso', () => {
		const fragt = (...a: Parameters<typeof im>) => !!im(...a).kandidaten.find((k) => k.id === 'binary_sensor.t')!.wohl_innen;
		expect([fragt('Bad', null), fragt('Oase', 'mdi:bathtub'), fragt('Oase', null, { zimmer: { x: 'bad' } }), fragt('Oase', null)]).toEqual([true, true, true, false]);
	});
});
