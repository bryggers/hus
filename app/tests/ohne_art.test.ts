/** Geräte, die Home Assistant kennt und Hus nicht zeigen kann (server/ha/ohne_art.ts): Die Suche in den Einstellungen sagt das, statt nichts zu finden. */
import { expect, it } from 'vitest';
import { finden, ohne_art_text, type OhneArt } from '#lib/einstellungen';
import { quellen_suchen } from '#lib/maschinenquelle';
import { bauplan, type HaZustand, type Register } from '#lib/server/ha/modell';
import { ohne_art } from '#lib/server/ha/ohne_art';

type Eintrag = Partial<Register['entities'][number]>;
/** `[Kennung, Gerät, Attribute, was sonst im Register steht]` */
type Zeile = [id: string, geraet: string | null, attribute?: Record<string, unknown>, eintrag?: Eintrag];
const KATEGORIE = { entity_category: 'config' };
function haus(zeilen: Zeile[], geraete: Partial<Register['geraete'][number]>[] = [], genutzt: string[] = []) {
	const zustaende = new Map(zeilen.map(([id, , attributes = {}]): [string, HaZustand] => [id, { state: 'on', attributes: { friendly_name: id, ...attributes }, seit: 1 }]));
	const namen = [...new Set(zeilen.flatMap(([, g]) => g ?? []))];
	const register: Register = { bereiche: [], etagen: [], geraete: [...namen.map((name) => ({ id: name, name, ...geraete.find((g) => g.id === name) })), ...geraete.filter((g) => !namen.includes(g.id!)).map((g) => ({ id: g.id!, ...g }))], entities: zeilen.map(([entity_id, device_id, , e]) => ({ entity_id, device_id, ...e })) };
	const maschinen = quellen_suchen(zustaende, register.entities, register.geraete, new Set());
	return ohne_art(register, zustaende, bauplan(register, zustaende, { geraete: new Map(), raeume: new Map() }).kandidaten, maschinen, (id) => genutzt.includes(id));
}
const namen = (...x: Parameters<typeof haus>) => haus(...x).map((g) => g.name).sort();

it('Lautsprecher und Bewegungsmelder stehen darin, eine Lampe nicht', () => {
	expect(namen([['media_player.k', 'Sonos Küche'], ['binary_sensor.b', 'Hue Flur', { device_class: 'motion' }], ['light.d', 'Decke'], ['switch.s', 'Steckdose'], ['vacuum.r', 'Robi'], ['media_player.tv', 'LG', { device_class: 'tv' }]])).toEqual(['Hue Flur', 'Sonos Küche']);
	// Ein Name aus Home Assistant geht vor, und wer dort ausgeblendet oder nur ein Dienst ist, fehlt.
	expect(namen([], [{ id: 'a', name: 'Echo', name_by_user: 'Echo Bad' }, { id: 'b', name: 'Alt', disabled_by: 'user' }, { id: 'c', name: 'Met.no', entry_type: 'service' }, { id: 'd' }])).toEqual(['Echo Bad']);
});
it('hängen an ihm nur Nebensachen, die Hus zeigen könnte, ist es trotzdem eins davon', () => {
	expect(namen([['media_player.k', 'Sonos Küche'], ['switch.crossfade', 'Sonos Küche', {}, KATEGORIE], ['media_player.a', 'Verstärker'], ['switch.zone', 'Verstärker']])).toEqual(['Sonos Küche', 'Verstärker']);
	// An der Lampe mit Bewegungsmelder und an der Kamera ist das, worauf es ankommt, da.
	expect(namen([['light.a', 'Hoflicht'], ['binary_sensor.a', 'Hoflicht', { device_class: 'motion' }], ['camera.e', 'Einfahrt'], ['binary_sensor.e', 'Einfahrt', { device_class: 'motion' }], ['switch.w', 'Taster'], ['binary_sensor.w', 'Taster', { device_class: 'motion' }]])).toEqual([]);
	// Ein Kontakt ohne Klasse steht für irgendetwas.
	expect(namen([['binary_sensor.x', 'Mikrofon']])).toEqual(['Mikrofon']);
});
/** Warum es ein Gerät hier nicht gibt, je Name. Ohne Grund ist es die Art. */
const weil = (...x: Parameters<typeof haus>) => Object.fromEntries(haus(...x).map((g) => [g.name, g.weil]));
const MISST = { device_class: 'power', unit_of_measurement: 'W' };
it('eine Maschine, die sich unter „Maschine hinzufügen“ eintragen lässt, ist kein Gerät, das Hus nicht zeigen kann', () => {
	// So legt SmartThings eine Waschmaschine an, ohne einen Schalter, den Hus zeigen könnte.
	const w: Zeile[] = [['sensor.w_zustand', 'Waschmaschine', { device_class: 'enum', options: ['pause', 'run', 'stop'] }], ['sensor.w_fertig', 'Waschmaschine', { device_class: 'timestamp' }], ['sensor.w_leistung', 'Waschmaschine', MISST], ['switch.w_blasen', 'Waschmaschine', {}, KATEGORIE]];
	expect(weil(w)).toEqual({ Waschmaschine: 'maschine' });
	expect(weil(w, [], ['sensor.w_leistung']), 'auch, wenn sie schon unter „Energie“ steht').toEqual({ Waschmaschine: 'maschine' });
	expect(weil([['sensor.ofen', 'Backofen', { device_class: 'enum', options: ['run', 'stop'] }]])).toEqual({ Backofen: undefined });
});
it('was Strom misst, zeigt Hus nur aus dem Energie-Dashboard', () => {
	const l: Zeile[] = [['sensor.netz', 'Stromzähler', MISST], ['sensor.pv', 'Wechselrichter', MISST], ['sensor.pv_volt', 'Wechselrichter', { device_class: 'voltage' }], ['sensor.pv_grad', 'Wechselrichter', { device_class: 'temperature' }]];
	expect(weil(l)).toEqual({ Stromzähler: 'strom', Wechselrichter: 'strom' });
	// Kann das Gerät noch etwas anderes, ist das Messen nur eine Zugabe.
	expect(weil([['media_player.v', 'Verstärker'], ['sensor.v', 'Verstärker', MISST]])).toEqual({ Verstärker: undefined });
});
it('was Hus schon liest, ohne dass es dafür ein Gerät gäbe, steht so da', () => {
	expect(weil([['sensor.netz', 'Stromzähler', MISST], ['event.k', 'Klingel', { device_class: 'doorbell' }]], [], ['sensor.netz', 'event.k'])).toEqual({ Stromzähler: 'genutzt', Klingel: 'genutzt' });
	const fuehler: Zeile[] = [['sensor.t', 'Fühler Bad', { device_class: 'temperature' }], ['sensor.b', 'Fühler Bad', { device_class: 'battery' }, { entity_category: 'diagnostic' }]];
	expect([weil(fuehler), weil(fuehler, [], ['sensor.t'])]).toEqual([{ 'Fühler Bad': 'misst' }, { 'Fühler Bad': 'misst' }]);
	// Der Bewegungsmelder sagt dem Raum nebenbei, wie warm es ist.
	const melder: Zeile[] = [['binary_sensor.b', 'Hue Flur', { device_class: 'motion' }], ['sensor.b', 'Hue Flur', { device_class: 'temperature' }]];
	expect([weil(melder), weil(melder, [], ['sensor.b'])]).toEqual([{ 'Hue Flur': undefined }, { 'Hue Flur': 'misst' }]);
});
it('ist dort nur die Entity abgeschaltet, liegt es daran', () => {
	const aus = (id: string, geraet: string, eintrag: Eintrag = {}) => ({ id, geraet, eintrag: { disabled_by: 'user', ...eintrag } });
	const l = [aus('light.t', 'Tischlampe'), aus('light.g', 'Gartenlampe', { disabled_by: 'device' }), aus('sensor.m', 'Mikrofon'), aus('switch.p', 'Router', KATEGORIE)];
	const register: Register = { bereiche: [], etagen: [], geraete: l.map(({ geraet }) => ({ id: geraet, name: geraet, ...(geraet === 'Gartenlampe' ? { disabled_by: 'user' } : {}) })), entities: l.map(({ id, geraet, eintrag }) => ({ entity_id: id, device_id: geraet, ...eintrag })) };
	const zustaende = new Map<string, HaZustand>([['sensor.leistung', { state: '3', attributes: MISST, seit: 1 }]]);
	register.entities.push({ entity_id: 'sensor.leistung', device_id: 'Tischlampe' });
	expect(ohne_art(register, zustaende, [], [], () => false).map((g) => [g.name, g.weil])).toEqual([['Tischlampe', 'aus'], ['Gartenlampe', 'aus'], ['Mikrofon', undefined], ['Router', undefined]]);
});
it('was in Home Assistant an keinem Gerät hängt, steht da, wenn es klingt wie eins', () => {
	expect(namen([['media_player.gruppe', null, { friendly_name: 'Alle Lautsprecher' }], ['sensor.vorlage', null], ['automation.x', null], ['light.gruppe', null]])).toEqual(['Alle Lautsprecher']);
});

const LEER = { geraete: [], bereiche: [], personen: [], ablaeufe: [], ich: { id: 'p' } } as unknown as Parameters<typeof finden>[1];
const suchen = (s: string, ...x: Parameters<typeof haus>) => finden(s, { ...LEER, ohne_art: haus(...x) }, new Set())!.ohne_art.map((g) => g.name);
it('Die Suche findet es unter seinem Namen, dem Hersteller und dem Wort, das jemand dafür hat', () => {
	const x: Parameters<typeof haus> = [[['media_player.k', 'Küche oben'], ['binary_sensor.b', 'Flur unten', { device_class: 'occupancy' }]], [{ id: 'Küche oben', manufacturer: 'Sonos', model: 'One SL' }]];
	expect(['sonos', 'lautsprecher', 'kuche', 'bewegungsmelder', 'one küche', 'rollladen'].map((s) => suchen(s, ...x))).toEqual([['Küche oben'], ['Küche oben'], ['Küche oben'], ['Flur unten'], ['Küche oben'], []]);
});
it('auch mit dem Raum dazu, so wie er in Hus heißt', () => {
	const l = haus([['media_player.k', 'One'], ['binary_sensor.b', 'Hue motion', { device_class: 'motion' }], ['media_player.alle', null, { friendly_name: 'Alle' }, { area_id: 'flur' }]], [{ id: 'One', manufacturer: 'Sonos', area_id: 'kueche' }, { id: 'Hue motion', area_id: 'flur' }]);
	const d = { ...LEER, ohne_art: l, bereiche: [{ id: 'kueche', name: 'Küche', ha_name: 'Kitchen' }, { id: 'flur', name: 'Diele', ha_name: 'Flur' }] } as unknown as Parameters<typeof finden>[1];
	expect(['sonos küche', 'lautsprecher küche', 'bewegungsmelder diele', 'lautsprecher diele', 'bewegungsmelder küche'].map((s) => finden(s, d, new Set())!.ohne_art.map((g) => g.name))).toEqual([['One'], ['One'], ['Hue motion'], ['Alle'], []]);
});
it('und sagt, woran es liegt', () => {
	const [a, b, c] = ['Sonos Küche', 'Sonos Bad', 'Sonos Flur'].map((name) => ({ name, worte: '', raum: null }));
	const mit = (name: string, weil: NonNullable<OhneArt['weil']>): OhneArt => ({ name, worte: '', raum: null, weil });
	expect([[a], [a, b], [a, b, c]].map(ohne_art_text)).toEqual([
		'„Sonos Küche“ gibt es in Home Assistant. Diese Art Gerät zeigt Hus nicht.',
		'„Sonos Küche“ und „Sonos Bad“ gibt es in Home Assistant. Solche Geräte zeigt Hus nicht.',
		'„Sonos Küche“ und 2\u00a0weitere gibt es in Home Assistant. Solche Geräte zeigt Hus nicht.'
	]);
	expect([[mit('Fühler Bad', 'misst')], [mit('Fühler Bad', 'misst'), mit('Fühler Flur', 'misst')], [mit('Trockner', 'maschine')], [mit('Stromzähler', 'strom')], [mit('Tischlampe', 'aus')], [mit('Klingel', 'genutzt')]].map((l) => ohne_art_text(l).split('Home Assistant. ')[1])).toEqual([
		'Hus nimmt davon nur Temperatur und Feuchte für seinen Raum.',
		'Hus nimmt davon nur Temperatur und Feuchte für ihre Räume.',
		'Trag die Maschine unter Konto mit „Maschine hinzufügen“ ein, dann zeigt Hus sie.',
		'Hus zeigt davon nur, was dort im Energie-Dashboard steht.',
		'Dort ist die Entität dazu deaktiviert, deshalb fehlt es hier.',
		'Hus nimmt davon schon, was es braucht.'
	]);
});
it('liegt es an Verschiedenem, steht beides da, und was Hus schon nimmt, nur für sich allein', () => {
	const [soundbar, wasch, fuehler] = [{ name: 'Soundbar', worte: '', raum: null }, { name: 'Waschmaschine', worte: '', raum: null, weil: 'maschine' as const }, { name: 'Fühler Bad', worte: '', raum: null, weil: 'misst' as const }];
	expect(ohne_art_text([fuehler, soundbar])).toBe('„Soundbar“ gibt es in Home Assistant. Diese Art Gerät zeigt Hus nicht.');
	expect(ohne_art_text([soundbar, wasch])).toBe('„Soundbar“ gibt es in Home Assistant. Diese Art Gerät zeigt Hus nicht. „Waschmaschine“ gibt es in Home Assistant. Trag die Maschine unter Konto mit „Maschine hinzufügen“ ein, dann zeigt Hus sie.');
});
