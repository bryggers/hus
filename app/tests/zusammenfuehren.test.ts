/** Wie eine Einrichtungsdatei ergänzt, was da ist, und was Hus vorher dazu sagt. Ohne Datenbank; durch den Server: tests/einrichtung.test.ts. */
import { describe, expect, it } from 'vitest';
import type { Posten } from '#lib/geladen';
import vorlage from '../werkzeuge/spielhaus.json';
import { EingabeFehler } from '#lib/server/eingabefehler';
import { ANGABEN, datei_aus, datei_lesen, EINSTELLUNG_NAMEN, GERAET, inhalt, RAUM, stand_aus, zusammenfuehren, type Stand } from '#lib/server/einrichtung_pruefen';
import { vorschau, WORTE, type Namen } from '#lib/server/vorschau';
import { SPALTEN } from '#lib/vorschlag';
import { durch_liste, nur_null, ohne, wege } from './stellen';
import { GEDULD } from './zufall';

const LEER = stand_aus({ raum: [], geraet: [], ablauf: [], einstellung: [] });
const dazu = (s: Stand, d: object) => zusammenfuehren(s, datei_lesen(JSON.stringify(d)));
/** Erst die eine Datei, dann die andere, und was danach gilt. */
const beide = (erst: object, dann: object) => datei_aus(dazu(dazu(LEER, erst), dann));
const geraete = (erst: object, dann: object) => beide({ geraete: erst }, { geraete: dann }).geraete;
const einstellung = (name: string, erst: unknown, dann: unknown) => beide({ einstellungen: { [name]: erst } }, { einstellungen: { [name]: dann } }).einstellungen[name];
const feld = (x: number, y = 0.3, b = 4) => ({ feld: [[x, y, b, 4]] });

describe('An Räumen und Geräten zählt jedes Feld für sich', () => {
	it('dem Schloss einen Namen geben nimmt ihm seine Tür nicht weg', () => {
		expect(geraete({ 'lock.haustuer': { rang: 1, angaben: { tuer: 'binary_sensor.haustuer', lang: 'Haustür' } } }, { 'lock.haustuer': { name: 'Schloss', symbol: 'schloss', angaben: { lang: 'Vordertür' } } })).toEqual({
			'lock.haustuer': { rang: 1, name: 'Schloss', symbol: 'schloss', angaben: { tuer: 'binary_sensor.haustuer', lang: 'Vordertür' } }
		});
	});
	it('null nimmt ein Feld weg, eine Angabe, alle Angaben oder den ganzen Eintrag. Was danach leer ist, geht mit', () => {
		const da = { 'light.a': { name: 'A', angaben: { lumen: 400, leise: true } } };
		expect(geraete(da, { 'light.a': { name: null } })).toEqual({ 'light.a': { angaben: { lumen: 400, leise: true } } });
		expect(geraete(da, { 'light.a': { angaben: { lumen: null } } })).toEqual({ 'light.a': { name: 'A', angaben: { leise: true } } });
		expect(geraete(da, { 'light.a': { angaben: null } })).toEqual({ 'light.a': { name: 'A' } });
		expect(geraete(da, { 'light.a': { angaben: { lumen: null, leise: null } } })).toEqual({ 'light.a': { name: 'A' } });
		expect(geraete(da, { 'light.a': { name: null, angaben: null } })).toEqual({});
		expect(geraete(da, { 'light.a': null })).toEqual({});
		expect(beide({ raeume: { bad: { name: 'Bad oben', rang: 2 } } }, { raeume: { bad: { rang: null, gross: true }, flur: null } }).raeume).toEqual({ bad: { name: 'Bad oben', gross: true } });
	});
	it('was von vorher nicht mehr dazu passt, geht mit. Nennt es die Datei selbst, ist es ein Fehler', () => {
		const da = { 'switch.pumpe': { angaben: { programm: 'sensor.p', fertig_um: 'sensor.f', wartet: 'sensor.w', freigabe: true } } };
		expect(geraete(da, { 'switch.pumpe': { angaben: { programm: null } } })).toEqual({ 'switch.pumpe': { angaben: { freigabe: true } } });
		expect(geraete(da, { 'switch.pumpe': { art: 'maschine' } })['switch.pumpe']).toEqual({ art: 'maschine', angaben: { programm: 'sensor.p', fertig_um: 'sensor.f', wartet: 'sensor.w' } });
		expect(() => geraete(da, { 'switch.pumpe': { art: 'maschine', angaben: { freigabe: true } } })).toThrow('„freigabe“ gibt es nur bei Schaltern');
		expect(geraete({ 'switch.pumpe': { art: 'maschine', rang: 1 } }, { 'switch.pumpe': { angaben: { freigabe: true } } })).toEqual({ 'switch.pumpe': { rang: 1, angaben: { freigabe: true } } });
		expect(() => geraete({ 'switch.pumpe': { art: 'maschine' } }, { 'switch.pumpe': { angaben: { lumen: 40 } } })).toThrow('nur bei Lampen');
		// Allein wäre es einer, mit dem Programm von vorher nicht.
		expect(() => geraete({}, { 'switch.pumpe': { angaben: { wartet: 'sensor.w' } } })).toThrow('gehört zu einem „programm“');
		expect(geraete({ 'switch.pumpe': { angaben: { programm: 'sensor.p' } } }, { 'switch.pumpe': { angaben: { wartet: 'sensor.w' } } })['switch.pumpe'].angaben).toEqual({ programm: 'sensor.p', wartet: 'sensor.w' });
	});
});

it('was an einem Gerät nach den Regeln von heute nicht mehr passt, steht nicht in der gesicherten Datei: Sonst ließe sie sich nicht wieder laden', () => {
	const geraet = [
		{ id: 'switch.lampe', name: 'Stehlampe', art: 'licht', angaben: { leise: true } },
		{ id: 'cover.markise', art: 'markise', angaben: { tuer: 'binary_sensor.t' } },
		{ id: 'water_heater.boiler', art: 'klima' },
		{ id: 'cover.tor', art: 'tor', angaben: { tuer: 'binary_sensor.t' } }
	];
	const da = stand_aus({ raum: [], geraet, ablauf: [], einstellung: [] });
	const datei = datei_aus(da);
	expect(datei.geraete).toEqual({ 'switch.lampe': { name: 'Stehlampe', angaben: { leise: true } }, 'cover.markise': { art: 'markise' }, 'cover.tor': { art: 'tor', angaben: { tuer: 'binary_sensor.t' } } });
	expect(datei_aus(dazu(LEER, datei))).toEqual(datei);
	// Auf demselben Hus ändert sie nichts.
	expect(datei_aus(dazu(da, datei))).toEqual(datei);
});

describe('Der Grundriss', () => {
	const PLAN = { wand: 0.3, arten: { ida: 'kind' }, himmel: { norden: 5, wetter: 'weather.zuhause' }, etagen: { eg: { raeume: { flur: feld(0.3), kueche: feld(4.5) }, tueren: [{ feld: [1, 0, 1, 0.3] }], moebel: [['sofa', 1, 1, 2, 1]] }, og: { zeilen: ['ida flur_oben bad', 'emil flur_oben bad'], hoehen: [2, 1] } } };
	const plan = (dann: unknown) => einstellung('grundriss', PLAN, dann) as typeof PLAN;

	it('wer die Himmelsrichtung nachträgt, behält alle Etagen', () => {
		expect(plan({ himmel: { norden: 12 } })).toEqual({ ...PLAN, himmel: { norden: 12, wetter: 'weather.zuhause' } });
	});
	it('je Etage zählt jeder Schlüssel für sich, und null nimmt ihn weg: Dann setzt Hus wieder selbst', () => {
		expect(plan({ etagen: { eg: { moebel: [['bett', 1, 1, 2, 1]], tueren: null } } }).etagen.eg).toEqual({ raeume: PLAN.etagen.eg.raeume, moebel: [['bett', 1, 1, 2, 1]] });
		expect(plan({ etagen: { eg: { moebel: [] } } }).etagen.eg.moebel).toEqual([]);
		// Die Räume einer Etage gehören zusammen: Sie dürfen sich nicht überschneiden.
		expect(plan({ etagen: { eg: { raeume: { flur: feld(2, 0.3, 8) } } } }).etagen.eg).toEqual({ ...PLAN.etagen.eg, raeume: { flur: feld(2, 0.3, 8) } });
	});
	it('die Arten zählen je Raum, eine Etage lässt sich ganz weglassen, und bleibt nichts übrig, gibt es keinen Plan', () => {
		expect(plan({ arten: { emil: 'kind', ida: null }, etagen: { og: null }, wand: null })).toEqual({ arten: { emil: 'kind' }, himmel: PLAN.himmel, etagen: { eg: PLAN.etagen.eg } });
		expect(plan({ arten: null, himmel: null, wand: null, etagen: null })).toBeUndefined();
	});
	it('Zeilen und Maße schließen einander aus, und zu neuen Zeilen gehören keine alten Höhen', () => {
		expect(plan({ etagen: { og: { zeilen: ['ida bad emil'] } } }).etagen.og).toEqual({ zeilen: ['ida bad emil'] });
		expect(plan({ etagen: { og: { hoehen: [1, 1] } } }).etagen.og).toEqual({ ...PLAN.etagen.og, hoehen: [1, 1] });
		expect(plan({ etagen: { og: { raeume: { ida: feld(0.3) } } } }).etagen.og).toEqual({ raeume: { ida: feld(0.3) } });
		expect(plan({ etagen: { eg: { zeilen: ['flur kueche -'] } } }).etagen.eg).toEqual({ zeilen: ['flur kueche -'] });
		expect(() => plan({ etagen: { og: { moebel: [] } } })).toThrow('Grundriss, og: moebel geht nur mit Maßen, nicht neben „zeilen“');
	});
	it('ein Raum liegt auf der Etage, die ihn in der Datei nennt, nie auf zweien', () => {
		expect(plan({ etagen: { eg: { raeume: { flur: feld(0.3), bad: feld(4.5) } } } }).etagen).toEqual({ eg: { ...PLAN.etagen.eg, raeume: { flur: feld(0.3), bad: feld(4.5) } }, og: { zeilen: ['ida flur_oben -', 'emil flur_oben -'], hoehen: [2, 1] } });
		expect(plan({ etagen: { og: { zeilen: ['ida kueche flur'] } } }).etagen).toEqual({ og: { zeilen: ['ida kueche flur'] } });
		expect(() => plan({ etagen: { eg: { raeume: { bad: feld(0.3) } }, dg: { raeume: { bad: feld(0.3) } } } })).toThrow('„bad“ steht in „eg“ und in „dg“');
	});
	it('jede Etage in Zeilen behält die Spalten, mit denen sie gemeint war', () => {
		const nach = (erst: object, dann: object) => einstellung('grundriss', erst, dann);
		const [drei, zwei] = [{ zeilen: ['bad flur_oben ida', 'bad flur_oben emil'] }, { zeilen: ['bad ida', 'flur_oben emil'] }];
		// Eine gesicherte mit den dreien von selbst, seitdem gelten für alle zwei.
		expect(nach({ spalten: [2, 1], etagen: { og: zwei } }, { etagen: { og: drei } })).toEqual({ spalten: [2, 1], etagen: { og: { ...drei, spalten: SPALTEN } } });
		// Und umgekehrt: Was neben den Etagen dazukommt oder wegfällt, macht keine kaputt, die schon da ist.
		expect(nach({ etagen: { og: drei } }, { spalten: [2, 1], etagen: { eg: { zeilen: ['kueche flur'] } } })).toEqual({ spalten: [2, 1], etagen: { eg: { zeilen: ['kueche flur'] }, og: { ...drei, spalten: SPALTEN } } });
		expect(nach({ spalten: [2, 1], etagen: { og: zwei } }, { spalten: null })).toEqual({ etagen: { og: { ...zwei, spalten: [2, 1] } } });
		// Passt ihre Zahl, gelten sie für alle, die selbst keine nennen.
		expect(nach({ etagen: { og: drei } }, { spalten: [1, 1, 1] })).toEqual({ spalten: [1, 1, 1], etagen: { og: drei } });
		expect(nach({ spalten: [2, 1] }, { etagen: { og: zwei } })).toEqual({ spalten: [2, 1], etagen: { og: zwei } });
	});
	it('sagt die Datei selbst, wie viele Spalten es sind, und sie passen nicht, bleibt das ein Fehler', () => {
		expect(() => einstellung('grundriss', {}, { spalten: [2, 1], etagen: { og: { zeilen: ['bad flur ida'] } } })).toThrow('stehen 3 Räume, es gibt aber 2 Spalten');
		expect(() => einstellung('grundriss', { spalten: [2, 1] }, { etagen: { og: { zeilen: ['bad flur ida emil'] } } })).toThrow('stehen 4 Räume, es gibt aber 2 Spalten');
		expect(() => einstellung('grundriss', { etagen: { og: { spalten: [2, 1], zeilen: ['bad ida'] } } }, { etagen: { og: { spalten: null } } })).toThrow('stehen 2 Räume, es gibt aber 3 Spalten');
	});
	it('was es nicht gibt, bleibt ein Fehler, auch neben etwas Richtigem', () => {
		expect(() => plan({ himmel: { sonne: 1 } })).toThrow('himmel');
		expect(() => plan({ etagen: { eg: { sofa: [] } } })).toThrow('sofa kennt Hus nicht');
		for (const falsch of [5, [], 'eg']) expect(() => plan({ etagen: falsch })).toThrow('„etagen“');
		expect(() => einstellung('grundriss', {}, { etagen: { eg: { moebel: [] } } })).toThrow('„raeume“ nennt je Bereich');
		expect(() => einstellung('grundriss', {}, { etagen: { eg: { zeilen: ['bad flur'] } } })).toThrow('Ohne „spalten“ sind es drei');
	});
	it('ein alter, der gar nicht stimmt, hält einen neuen nicht auf: Hus zeichnet ihn ohnehin nicht', () => {
		for (const wert of ['{kaputt', '{"moebel":{"ida":"bett"}}']) expect(datei_aus(dazu(stand_aus({ raum: [], geraet: [], ablauf: [], einstellung: [{ schluessel: 'grundriss', wert }] }), { einstellungen: { grundriss: { arten: { ida: 'kind' } } } })).einstellungen.grundriss).toEqual({ arten: { ida: 'kind' } });
	});
});

describe('Die anderen Einstellungen', () => {
	it('Leuchten zählen je Lampe, das Licht je Raum', () => {
		const lampen = { 'light.a': { ort: [0.1, 0.1], weite: 2 }, 'light.b': { ort: [0.2, 0.2] } };
		expect(einstellung('leuchten', lampen, { 'light.a': { ort: [0.5, 0.5] }, 'light.b': null, 'light.c': { lumen: 40 } })).toEqual({ 'light.a': { ort: [0.5, 0.5] }, 'light.c': { lumen: 40 } });
		const licht = { bad: { ohne: ['light.a'] }, flur: { nebenan: ['bad'] } };
		expect(einstellung('licht', licht, { bad: { regler: ['light.b'] }, keller: { ohne: ['light.c'] }, flur: null })).toEqual({ bad: { regler: [{ lampen: ['light.b'] }] }, keller: { ohne: ['light.c'] } });
	});
	it('alles andere gilt im Ganzen', () => {
		expect(einstellung('auto', { entity: 'sensor.tank', name: 'Kombi', preis: 'sensor.super' }, { entity: 'sensor.akku', name: 'Kleiner' })).toEqual({ entity: 'sensor.akku', name: 'Kleiner' });
		expect(einstellung('strom', { netz: 'sensor.a', haus: 'sensor.b' }, { netz: 'sensor.c' })).toEqual({ netz: 'sensor.c' });
		expect(beide({ ablaeufe: [{ id: 'nacht', name: 'Nacht', entity: 'script.nacht', von: 20, bis: 4 }] }, { ablaeufe: [{ id: 'nacht', name: 'Nacht', entity: 'script.nacht' }, { id: 'los', name: 'Los', entity: 'script.los', titel: null }] }).ablaeufe).toEqual([
			{ id: 'nacht', name: 'Nacht', titel: 'Nacht', symbol: 'mond', entity: 'script.nacht', rang: 0, pruefungen: [] },
			{ id: 'los', name: 'Los', titel: 'Los', symbol: 'mond', entity: 'script.los', rang: 0, pruefungen: [] }
		]);
	});
	it('kommt eine als Text, wie früher von der Kommandozeile, geht es auch', () => {
		expect(einstellung('strom', null, '{"netz":"sensor.a"}')).toEqual({ netz: 'sensor.a' });
		expect(einstellung('nur_zeigen', null, '["oeffnen"]')).toEqual(['oeffnen']);
		for (const falsch of ['null', '{kaputt', '5']) expect(() => einstellung('strom', null, falsch), falsch).toThrow('strom');
	});
});

describe('null nimmt etwas weg, egal, wie tief es steht', () => {
	const flur = { feld: [[0.3, 0.3, 4, 4]], text: [1, 1, 2, 1], wand: 0.2 };
	const auto = { entity: 'sensor.tank', name: 'Kombi', preis: 'sensor.super' };
	/** Eine Etage, und was `dann` von ihr übrig lässt. */
	const etage = (erst: object, dann: unknown) => (einstellung('grundriss', { etagen: { eg: erst } }, { etagen: { eg: dann } }) as { etagen: Record<string, unknown> } | undefined)?.etagen.eg;

	it.each<[string, unknown, unknown, unknown]>([
		// Allein nimmt es nur sich selbst weg, neben etwas anderem gilt das Neue, als stünde die Zeile nicht da.
		['auto', auto, { preis: null }, { entity: 'sensor.tank', name: 'Kombi' }],
		['auto', auto, { entity: 'sensor.akku', name: 'Kleiner', preis: null, stand: null }, { entity: 'sensor.akku', name: 'Kleiner' }],
		['auto', auto, { entity: null, name: null, preis: null }, undefined],
		['klingel', { entity: 'event.k', bei: 'ring', tuer: 'binary_sensor.t' }, { tuer: null }, { entity: 'event.k', bei: 'ring' }],
		['muell', { entity: 'switch.m', bei: 'off' }, { entity: 'switch.m', bei: null }, { entity: 'switch.m' }],
		['strom', { netz: 'sensor.a', haus: 'sensor.b' }, { haus: null }, { netz: 'sensor.a' }],
		['apps', { gross: ['A'], klein: ['B'] }, { klein: null }, { gross: ['A'], klein: [] }],
		['leuchten', { 'light.a': { ort: [0.1, 0.1], weite: 2 } }, { 'light.a': { weite: null } }, { 'light.a': { ort: [0.1, 0.1] } }],
		['leuchten', { 'light.a': { ort: [0.1, 0.1], weite: 2 } }, { 'light.a': { ort: [0.5, 0.5], weite: null } }, { 'light.a': { ort: [0.5, 0.5] } }],
		['licht', { bad: { ohne: ['light.a'], nebenan: ['ida'] } }, { bad: { nebenan: null } }, { bad: { ohne: ['light.a'] } }],
		['licht', { bad: { ohne: ['light.a'] } }, { bad: { regler: [{ name: null, lampen: ['light.b'] }], ohne: null } }, { bad: { regler: [{ lampen: ['light.b'] }] } }],
		['grundriss', { himmel: { norden: 5, solar: { kwp: 8, neigung: 30, nach: 's' } } }, { himmel: { solar: null } }, { himmel: { norden: 5 } }],
		['grundriss', { himmel: { norden: 5 } }, { himmel: { norden: null } }, undefined]
	])('%s: %j und dann %j', (name, erst, dann, danach) => {
		expect(einstellung(name, erst, dann)).toEqual(danach);
		// Zweimal geladen, und wo nichts davon da war: beides kein Fehler.
		expect(einstellung(name, danach ?? null, dann)).toEqual(danach);
	});
	it('auch an einem Raum im Plan und den Raum selbst', () => {
		const da = { raeume: { flur, bad: { feld: [[4.5, 0.3, 4, 4]] } }, seiten: { 'cover.a': 'n', 'cover.b': 's' }, tueren: [{ feld: [1, 0, 1, 0.3], id: 'binary_sensor.t' }] };
		expect(etage(da, { raeume: { flur: { text: null } } })).toEqual({ ...da, raeume: { ...da.raeume, flur: { feld: flur.feld, wand: 0.2 } } });
		expect(etage(da, { raeume: { bad: null }, seiten: { 'cover.a': null } })).toEqual({ ...da, raeume: { flur }, seiten: { 'cover.b': 's' } });
		expect(etage(da, { raeume: { flur: { ...flur, wand: null }, bad: null }, tueren: [{ feld: [1, 0, 1, 0.3], id: null }] })).toEqual({ ...da, raeume: { flur: { feld: flur.feld, text: flur.text } }, tueren: [{ feld: [1, 0, 1, 0.3] }] });
		expect(etage(da, { seiten: { 'cover.a': null, 'cover.b': null } })).toEqual({ raeume: da.raeume, tueren: da.tueren });
	});
	it('gehen die Räume einer Etage weg, ordnet Hus sie wieder selbst an. Nur vergessen ist ein Fehler', () => {
		for (const weg of [{ raeume: null }, { raeume: { flur: null } }]) expect(etage({ raeume: { flur }, moebel: [] }, weg), JSON.stringify(weg)).toBeUndefined();
		expect(etage({ zeilen: ['flur bad -'], hoehen: [1] }, { zeilen: null })).toBeUndefined();
		expect(() => etage({ raeume: { flur } }, { raeume: {} })).toThrow('„raeume“ nennt je Bereich');
		// Von Zeilen auf Maße und zurück, und was dafür geht, steht ausdrücklich da.
		expect(etage({ zeilen: ['flur bad -'], hoehen: [1] }, { zeilen: null, hoehen: null, raeume: { flur } })).toEqual({ raeume: { flur } });
		expect(etage({ raeume: { flur }, moebel: [] }, { raeume: null, moebel: null, zeilen: ['flur bad -'] })).toEqual({ zeilen: ['flur bad -'] });
		// Dort gibt es gar keine Zeilen.
		expect(etage({ raeume: { flur } }, { zeilen: null })).toEqual({ raeume: { flur } });
	});
	it('auch ein Raum in einer Etage aus Zeilen, die anderen bleiben, wo sie sind', () => {
		const zeilen = { zeilen: ['flur bad ida', 'flur - ida'], hoehen: [2, 1] };
		expect(etage(zeilen, { raeume: { bad: null, flur: null } })).toEqual({ zeilen: ['- - ida', '- - ida'], hoehen: [2, 1] });
		expect(etage(zeilen, { raeume: { bad: null, flur: null, ida: null } })).toBeUndefined();
		// Dort steht an einem Raum nichts, und Maße hat die Etage keine.
		for (const nichts of [{ raeume: { bad: { text: null } } }, { raeume: null }, { raeume: { keller: null } }]) expect(etage(zeilen, nichts), JSON.stringify(nichts)).toEqual(zeilen);
	});
	it('ein Raum, der nur auf der falschen Etage weg soll, bleibt auf der richtigen', () => {
		const plan = { etagen: { eg: { raeume: { flur } }, og: { raeume: { bad: { feld: [[0.3, 0.3, 4, 4]] } } } } };
		for (const eg of [{ raeume: { bad: null } }, { raeume: { bad: { text: null } } }]) expect(einstellung('grundriss', plan, { etagen: { eg } })).toEqual(plan);
	});
	it('wann ein Fernseher oben steht: „nur bei Licht“ geht einzeln weg, eine halbe Zeit nicht', () => {
		const tv = (erst: unknown, dann: unknown) => geraete({ 'media_player.tv': { angaben: { oben: erst } } }, { 'media_player.tv': { angaben: { oben: dann } } })['media_player.tv']?.angaben;
		expect(tv({ von: 19, bis: 2, licht: true }, { licht: null })).toEqual({ oben: { von: 19, bis: 2 } });
		expect(tv({ licht: true }, { licht: null })).toBeUndefined();
		expect(tv(true, { licht: null })).toEqual({ oben: true });
		expect(() => tv({ von: 19, bis: 2 }, { von: null })).toThrow('„von“ und „bis“ gehören zusammen');
	});
	it.each<[string, object, string]>([
		['am Plan', { grundriss: { himel: null } }, 'himel kennt Hus nicht'],
		['auf einer Etage', { grundriss: { etagen: { eg: { moeble: null } } } }, 'moeble kennt Hus nicht'],
		['an einem Raum', { grundriss: { etagen: { eg: { raeume: { flur: { txt: null } } } } } }, 'txt kennt Hus nicht'],
		['am Himmel', { grundriss: { himmel: { nordden: null } } }, 'himmel'],
		['an einer Leuchte', { leuchten: { 'light.a': { weitee: null } } }, 'weitee kennt Hus nicht'],
		['am Licht', { licht: { bad: { nebnan: null } } }, 'nebnan kennt Hus nicht'],
		['am Strom', { strom: { netzz: null } }, 'netzz kennt Hus nicht'],
		['am Auto', { auto: { preiss: null } }, 'Auto:']
	])('ein vertippter Name fällt auch dann auf: %s', (_, einstellungen, satz) => {
		const da = dazu(LEER, { einstellungen: { grundriss: { etagen: { eg: { raeume: { flur } } }, himmel: { norden: 5 } }, leuchten: { 'light.a': { ort: [0.1, 0.1] } }, licht: { bad: { ohne: ['light.a'] } }, strom: { netz: 'sensor.a' }, auto } });
		expect(() => dazu(da, { einstellungen })).toThrow(satz);
	});
});

describe('Ein Fehler sagt, wo es steht und was stattdessen ginge', () => {
	it.each([
		['Eine Angabe, die nicht passt', { geraete: { 'light.a': { angaben: { lumen: 'viel' } } } }, 'light.a, angaben: „lumen“ passt so nicht'],
		['Tief darin', { geraete: { 'media_player.tv': { angaben: { oben: { von: 20 } } } } }, 'media_player.tv, angaben, oben: „von“ und „bis“ gehören zusammen'],
		['Eine Einstellung ohne ihre Hülle', { klingel: { entity: 'event.k' } }, '„klingel“ steht zu weit oben, es gehört unter „einstellungen“'],
		['Ein Gerät ohne seine Hülle', { 'light.a': {} }, '„light.a“ steht zu weit oben, es gehört unter „geraete“'],
		['Eine Art, die es nicht gibt', { geraete: { 'light.a': { art: 'lampe' } } }, 'Es gibt licht, rollladen'],
		['Ein vertipptes Symbol', { geraete: { 'light.a': { symbol: 'waschmaschin' } } }, 'Vielleicht „waschmaschine“?'],
		['Eine Einstellung, die es nicht gibt', { einstellungen: { kingel: {} } }, 'Es gibt rollladen_mitte, strom'],
		['__proto__ als Raum', JSON.parse('{"raeume":{"__proto__":{"name":"X"}}}'), 'ist kein Bereich']
	])('%s', (_, d, satz) => expect(() => dazu(LEER, d)).toThrow(satz));
	it('ein Komma zu viel: in welcher Zeile', () => {
		expect(() => datei_lesen('{\n\t"raeume": {\n\t\t"bad": { "rang": 1 },\n\t}\n}')).toThrow('kein lesbares JSON. Der Fehler steckt etwa in Zeile 4.');
	});
	it('was danach zu viel wäre, ginge gesichert nicht wieder hinein', () => {
		const viele = (von: number) => ({ raeume: Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`r${von + i}`, { rang: 1 }])) });
		expect(() => beide(viele(0), viele(300))).toThrow('Es gehen höchstens 500');
	});
});

describe('Was Hus vorher sagt', () => {
	const NAMEN: Namen = { raum: (id) => ({ bad: 'Bad', flur: 'Flur', kueche: 'Küche', ida: 'Ida' })[id], geraet: (id) => ({ 'lock.haustuer': 'Haustür', 'light.a': 'Stehlampe' })[id], etage: (id) => ({ eg: 'Erdgeschoss', og: 'Obergeschoss' })[id] };
	const DA = {
		raeume: { bad: { name: 'Bad oben', rang: 1 }, flur: { rang: 2 } },
		geraete: { 'lock.haustuer': { name: 'Schloss', angaben: { tuer: 'binary_sensor.haustuer' } }, 'light.a': { rang: 1 }, 'switch.b': { rang: 2 } },
		ablaeufe: [{ id: 'nacht', name: 'Gute Nacht', entity: 'script.nacht', von: 20, bis: 4, pruefungen: [{ soll: 'ab', text: 'Zu', ids: ['lock.haustuer'] }, { soll: 'an', text: 'An', ids: ['switch.b'] }] }],
		einstellungen: {
			grundriss: { wand: 0.3, arten: { ida: 'kind' }, etagen: { eg: { raeume: { flur: feld(0.3), kueche: feld(4.5) }, moebel: [['sofa', 1, 1, 2, 1], ['bett', 1, 1, 2, 1], ['regal', 1, 1, 2, 1]], treppen: [{ feld: [1, 1, 1, 3], nach: 'n' }] }, og: { zeilen: ['ida bad -'], hoehen: [1] } } },
			leuchten: { 'light.a': { ort: [0.1, 0.1], weite: 2 }, 'light.b': { ort: [0.2, 0.2] } },
			licht: { bad: { ecken: [{ name: 'Links', regler: ['light.a'] }, { name: 'Rechts', regler: ['light.b'] }] } },
			auto: { entity: 'sensor.tank', name: 'Kombi', preis: 'sensor.super' },
			nur_zeigen: ['oeffnen', 'heizung']
		}
	};
	const zeilen = (l: Posten[]) => l.map((p) => `${p.titel}: ${p.neben}`.replaceAll('\u00a0', ' '));
	const sagt = (d: object) => {
		const alt = dazu(LEER, DA);
		const { anders, weg } = vorschau(alt, dazu(alt, d), NAMEN);
		return [zeilen(anders), zeilen(weg)];
	};

	it.each<[string, object, string[], string[]]>([
		['dieselbe Datei noch einmal', DA, [], []],
		['gezählt und mit Namen, wie sie im Haus heißen', { raeume: { bad: { rang: 3 }, kueche: { rang: 1 }, flur: { rang: 2 } }, geraete: { 'light.a': { rang: 5 }, 'light.neu': { rang: 1 } } }, ['2 Räume: Bad und Küche', '2 Geräte: Stehlampe und light.neu'], []],
		['ein einzelnes Feld', { geraete: { 'lock.haustuer': { angaben: { tuer: null } } }, raeume: { bad: { name: null } } }, [], ['Raum Bad: Name', 'Haustür: Tür dazu']],
		['ein ganzer Eintrag', { geraete: { 'light.a': null }, einstellungen: { auto: null } }, [], ['Stehlampe: alles, was dazu eingestellt ist', 'Auto: alles, was dazu eingestellt ist']],
		['eine Etage mit weniger Räumen und Möbeln', { einstellungen: { grundriss: { etagen: { eg: { raeume: { flur: feld(0.3) }, moebel: [['sofa', 1, 1, 2, 1]], treppen: null } } } } }, ['Grundriss Erdgeschoss: Räume und Möbel'], ['Grundriss Erdgeschoss: Küche, 2 Möbel und 1 Treppe']],
		['ein Raum, der nur die Etage wechselt, fällt nicht weg. In Zeilen hat er aber keine Maße mehr', { einstellungen: { grundriss: { etagen: { og: { zeilen: ['ida bad kueche'], hoehen: [1] } } } } }, ['Grundriss Erdgeschoss: Räume', 'Grundriss Obergeschoss: Räume'], ['Grundriss Erdgeschoss: Maße (Küche)']],
		['und mit Maßen behält er alles, was an ihm steht', { einstellungen: { grundriss: { etagen: { og: { raeume: { bad: feld(0.3), ida: feld(4.5), kueche: feld(9) } } } } } }, ['Grundriss Erdgeschoss: Räume', 'Grundriss Obergeschoss: Räume'], ['Grundriss Obergeschoss: Höhen der Zeilen']],
		['neue Zeilen', { einstellungen: { grundriss: { etagen: { og: { zeilen: ['ida ida -'] } } } } }, ['Grundriss Obergeschoss: Räume'], ['Grundriss Obergeschoss: Bad und Höhen der Zeilen']],
		['eine Etage weniger', { einstellungen: { grundriss: { etagen: { og: null } } } }, [], ['Grundriss Obergeschoss: ganz, Hus ordnet die Räume wieder selbst an']],
		['gar kein Grundriss mehr', { einstellungen: { grundriss: null, leuchten: null } }, [], ['Grundriss: ganz, Hus ordnet die Räume wieder selbst an', 'Leuchten im Grundriss: alle 2']],
		['jeder Teil des Plans für sich weg', { einstellungen: { grundriss: { etagen: null, wand: null, arten: null } } }, [], ['Grundriss: ganz, Hus ordnet die Räume wieder selbst an']],
		['was für alle Etagen gilt', { einstellungen: { grundriss: { wand: null, arten: { ida: null, bad: 'wanne' }, himmel: { norden: 3 } } } }, ['Grundriss: Himmelsrichtung und Zimmerart von Bad'], ['Grundriss: Außenwand und Zimmerart von Ida']],
		['Leuchten und Licht', { einstellungen: { leuchten: { 'light.a': { ort: [0.3, 0.3] }, 'light.b': { ort: [0.2, 0.2] } }, licht: { bad: { ecken: [{ name: 'Links', regler: ['light.a'] }] }, flur: { ohne: ['light.b'] } } } }, ['1 Leuchte: Stehlampe', 'Licht nach Ecken: Bad und Flur'], ['Leuchte Stehlampe: Reichweite', 'Licht, Bad: 1 Ecke (light.b)']],
		['ein Auto ohne Preis, und Öffnen ist wieder erlaubt', { einstellungen: { auto: { entity: 'sensor.tank', name: 'Kombi' }, nur_zeigen: ['heizung'], wetter: 'weather.a' } }, ['3 Einstellungen: Auto, Nur zeigen und Wetter'], ['Auto: Preis', 'Nur zeigen: Aufschließen und Tor öffnen']],
		['ein kürzerer Ablauf', { ablaeufe: [{ id: 'nacht', name: 'Gute Nacht', entity: 'script.nacht', pruefungen: [{ soll: 'ab', text: 'Zu', ids: ['lock.haustuer'] }] }] }, ['1 Ablauf: Gute Nacht'], ['Ablauf Gute Nacht: 1 Punkt (switch.b) und Zeitraum']]
	])('%s', (_, d, anders, weg) => {
		const [a, w] = sagt(d);
		expect(a).toEqual(anders);
		expect(w.map((x) => x.split(/, | und |: /).sort())).toEqual(weg.map((x) => x.split(/, | und |: /).sort()));
	});
	it('die Räume der Vorlage noch einmal, aber nur mit ihren Maßen: Dach, Wand und alle Plätze gehen dabei verloren', () => {
		const alt = dazu(LEER, vorlage);
		const etagen = Object.fromEntries(Object.entries(vorlage.einstellungen.grundriss.etagen).map(([id, e]) => [id, { raeume: Object.fromEntries(Object.entries(e.raeume).map(([r, p]) => [r, { feld: p.feld, ...('boden' in p ? { boden: true } : {}) }])) }]));
		const { anders, weg } = vorschau(alt, dazu(alt, { einstellungen: { grundriss: { etagen } } }), { ...NAMEN, raum: (id) => ({ garage: 'Garage', dachboden: 'Dachboden', wohnzimmer: 'Wohnzimmer', kueche: 'Küche', flur: 'Flur', flur_oben: 'Flur oben' })[id] });
		expect(zeilen(anders)).toEqual(['Grundriss Erdgeschoss: Räume', 'Grundriss Obergeschoss: Räume', 'Grundriss Draußen: Räume']);
		expect(zeilen(weg)).toEqual(['Grundriss Erdgeschoss: Platz des Namens (5 Räume) und Platz der Lampen (Wohnzimmer, Flur und Küche)', 'Grundriss Obergeschoss: Platz des Namens (6 Räume) und Platz der Lampen (Flur oben)', 'Grundriss Draußen: Platz des Namens (garten, Garage und Dachboden), Platz der Lampen (garten), eigene Wandstärke (Garage) und Dach (Dachboden)']);
	});
	it.each<[string, object, object, string[]]>([
		['Fenster ohne ihren Rollladen', { einstellungen: { grundriss: { etagen: { eg: { raeume: { flur: feld(0.3) }, fenster: [{ feld: [1, 0, 1, 0.3], id: 'light.a', fluegel: 2 }, { feld: [3, 0, 1, 0.3], id: 'cover.b' }] } } } } }, { einstellungen: { grundriss: { etagen: { eg: { fenster: [{ feld: [1, 0, 1, 0.3] }, { feld: [3, 0, 1, 0.3], id: 'cover.b' }] } } } } }, ['Grundriss Erdgeschoss: Gerät dazu (1 Fenster) und Zahl der Flügel (1 Fenster)']],
		['ein Fenster weniger, und an den anderen fehlt der Rollladen', { einstellungen: { grundriss: { etagen: { eg: { raeume: { flur: feld(0.3) }, fenster: [{ feld: [1, 0, 1, 0.3], id: 'cover.a' }, { feld: [3, 0, 1, 0.3], id: 'light.a' }, { feld: [5, 0, 1, 0.3], id: 'cover.c' }] } } } } }, { einstellungen: { grundriss: { etagen: { eg: { fenster: [{ feld: [1, 0, 1, 0.3] }, { feld: [5, 0, 1, 0.3] }] } } } } }, ['Grundriss Erdgeschoss: 1 Fenster (Stehlampe) und Gerät dazu (2 Fenster)']],
		['alle neu vermessen, eins weniger: Welches, sagt dann nichts', { einstellungen: { grundriss: { etagen: { eg: { raeume: { flur: feld(0.3) }, fenster: [{ feld: [1, 0, 1, 0.3], id: 'cover.a' }, { feld: [3, 0, 1, 0.3], id: 'light.a' }] } } } } }, { einstellungen: { grundriss: { etagen: { eg: { fenster: [{ feld: [1.1, 0, 1, 0.3] }] } } } } }, ['Grundriss Erdgeschoss: 1 Fenster und Gerät dazu (1 Fenster)']],
		['zwei Türen weniger, eine davon mit Kontakt', { einstellungen: { grundriss: { etagen: { eg: { raeume: { flur: feld(0.3) }, tueren: [{ feld: [1, 0, 1, 0.3], id: 'lock.haustuer' }, { feld: [3, 0, 1, 0.3] }, { feld: [5, 0, 1, 0.3] }] } } } } }, { einstellungen: { grundriss: { etagen: { eg: { tueren: [{ feld: [5, 0, 1, 0.3] }] } } } } }, ['Grundriss Erdgeschoss: 2 Türen (darunter Haustür)']],
		['eine Sonne von zweien', { einstellungen: { strom: { sonne: ['sensor.a', 'sensor.b'] } } }, { einstellungen: { strom: { sonne: 'sensor.a' } } }, ['Strom: sensor.b (Sonne)']],
		['eine Lampe aus ihrer Ecke', { einstellungen: { licht: { bad: { ecken: [{ name: 'Links', regler: ['light.a', 'light.b'] }] } } } }, { einstellungen: { licht: { bad: { ecken: [{ name: 'Links', regler: ['light.b'] }] } } } }, ['Licht, Bad: Stehlampe (Ecken)']],
		['„keine Möbel“: Danach stellt Hus wieder welche hin', { einstellungen: { grundriss: { etagen: { eg: { raeume: { flur: feld(0.3) }, moebel: [] } } } } }, { einstellungen: { grundriss: { etagen: { eg: { moebel: null } } } } }, ['Grundriss Erdgeschoss: Möbel']],
		['ein Fernseher, der auf einmal immer oben steht', { geraete: { 'media_player.tv': { angaben: { oben: { von: 19, bis: 2, licht: true } } } } }, { geraete: { 'media_player.tv': { angaben: { oben: true } } } }, ['media_player.tv: Uhrzeit und nur bei Licht (ganz oben auf „Jetzt“)']],
		['ein Punkt, der eine Tür nicht mehr ansieht', { ablaeufe: [{ id: 'los', name: 'Los', entity: 'script.los', pruefungen: [{ soll: 'zu', text: 'Zu', ids: ['lock.haustuer', 'cover.b'], frist: 30 }] }] }, { ablaeufe: [{ id: 'los', name: 'Los', entity: 'script.los', pruefungen: [{ soll: 'zu', text: 'Zu', ids: ['cover.b'] }] }] }, ['Ablauf Los: Haustür (Punkte) und Frist (1 Punkt)']]
	])('auch, was in etwas anderem steckt: %s', (_, erst, dann, weg) => {
		const alt = dazu(LEER, erst);
		expect(zeilen(vorschau(alt, dazu(alt, dann), NAMEN).weg)).toEqual(weg);
	});
	it('neue Spalten fürs Haus: Eine Etage, die ihre behält, ändert sich nicht', () => {
		const alt = dazu(LEER, { einstellungen: { grundriss: { etagen: { og: { zeilen: ['ida bad flur'] } } } } });
		const { anders, weg } = vorschau(alt, dazu(alt, { einstellungen: { grundriss: { spalten: [2, 1] } } }), NAMEN);
		expect([zeilen(anders), weg]).toEqual([['Grundriss: Breiten der Spalten'], []]);
	});
	it('ein Plan ohne Etagen: Hus ordnet nichts neu an, es fehlt nur, was für ein Zimmer das ist', () => {
		const alt = dazu(LEER, { einstellungen: { grundriss: { arten: { ida: 'kind' } } } });
		expect(zeilen(vorschau(alt, dazu(alt, { einstellungen: { grundriss: null } }), NAMEN).weg)).toEqual(['Grundriss: Zimmerart von Ida']);
	});
	it('viele nur mit den ersten Namen, was wegfällt aber ganz: Vielleicht ist „Nur mit Passkey“ dabei', () => {
		expect(sagt({ geraete: Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`light.l${i}`, { rang: 1 }])) })[0]).toEqual(['12 Geräte: light.l0, light.l1, light.l2, light.l3 und 8 weitere']);
		const alt = dazu(LEER, { geraete: { 'switch.relais': { name: 'Relais', symbol: 'schalter', raum: 'flur', rang: 1, angaben: { lang: 'Relais 3', leise: true, freigabe: true } } } });
		expect(zeilen(vorschau(alt, dazu(alt, { geraete: { 'switch.relais': { name: null, symbol: null, raum: null, angaben: null } } }), NAMEN).weg)).toEqual(['switch.relais: Name, Symbol, Raum, Name im Satz, steht nur im Raum und Nur mit Passkey']);
	});
	it('geht an einem Gerät alles weg, steht trotzdem da, was davon geschützt hat', () => {
		const alt = dazu(LEER, { geraete: { 'switch.oeffner': { name: 'Öffner', angaben: { freigabe: true } }, 'lock.haustuer': { rang: 1, angaben: { tuer: 'binary_sensor.haustuer' } }, 'cover.a': { art: 'tor' }, 'switch.summer': { name: 'Summer', angaben: { freigabe: false } } } });
		expect(zeilen(vorschau(alt, dazu(alt, { geraete: { 'switch.oeffner': null, 'lock.haustuer': null, 'cover.a': null, 'switch.summer': null } }), NAMEN).weg)).toEqual([
			'switch.oeffner: alles, was dazu eingestellt ist, auch Nur mit Passkey',
			'Haustür: alles, was dazu eingestellt ist, auch Tür dazu',
			'cover.a: alles, was dazu eingestellt ist, auch was es ist',
			'switch.summer: alles, was dazu eingestellt ist'
		]);
	});
	it('jedes Feld der Datei hat ein Wort: Sonst stünde dort sein Schlüssel', () => {
		expect(Object.keys(WORTE.raum).sort()).toEqual(Object.keys(RAUM).sort());
		expect(Object.keys(WORTE.geraet).sort()).toEqual([...Object.keys(GERAET).filter((k) => k !== 'angaben'), ...Object.keys(ANGABEN)].sort());
		expect([...Object.keys(WORTE.einstellung), 'grundriss', 'leuchten', 'licht', 'regner'].sort()).toEqual([...EINSTELLUNG_NAMEN].sort());
	});
});

describe('Jede Stelle einer vollen Einrichtung, eine nach der anderen', () => {
	/** Von allem etwas, was in einer Datei stehen kann: die Vorlage und dazu, was sie auslässt. */
	const VOLL = datei_aus(
		dazu(dazu(LEER, vorlage), {
			raeume: { bad: { sichtbar: true, name: 'Bad oben', etage: 'og', gross: true, temperatur: 'sensor.bad', feuchte: 'sensor.bad_feuchte' } },
			geraete: {
				'media_player.tv': { sichtbar: true, art: 'tv', raum: 'wohnzimmer', symbol: 'licht', angaben: { oben: { von: 19, bis: 2, licht: true } } },
				'switch.kaffee': { angaben: { freigabe: true, leise: true, laeuft: 'binary_sensor.k', leistung: 'sensor.k', stoerung: 'binary_sensor.k2', programm: 'sensor.k3', fertig_um: 'sensor.k4', wartet: 'sensor.k5', nur_wenn: 'input_boolean.k' } },
				'light.esstisch': { angaben: { lumen: 800, pflege: 3 } },
				'binary_sensor.usv': { art: 'maschine', symbol: 'usv', angaben: { ladung: 'sensor.u1', rest: 'sensor.u2', aus_um: 'sensor.u3', nur_weg: true } }
			},
			ablaeufe: [{ id: 'los', name: 'Los', entity: 'script.los', freigabe: true, pruefungen: [{ soll: 'zu', text: 'Alles zu', neben: 'auch oben', ids: ['cover.garagentor', 'binary_sensor.haustuer'], nach: 5, frist: 40 }, { soll: 'licht_aus', text: 'Aus', raeume: ['bad', 'flur'] }] }],
			einstellungen: {
				strom: { netz: 'sensor.a', sonne: ['sensor.b', 'sensor.c'], speicher: 'sensor.d', haus: 'sensor.e' },
				nur_zeigen: ['oeffnen', 'heizung'], ha_namen: 'aus', wetter: 'weather.a',
				klingel: { entity: 'event.k', bei: 'ring', tuer: 'binary_sensor.haustuer' }, muell: { entity: 'switch.m', bei: 'off' },
				auto: { entity: 'sensor.t', name: 'Kombi', symbol: 'zapfsaeule', reichweite: 'sensor.r', stand: 'sensor.s', preis: 'sensor.p' },
				apps: { gross: ['A', 'B'], klein: ['C', 'D'] },
				leuchten: { 'light.reihe': { raum: 'bad', ort: [0.1, 0.1], weitere: [[0.2, 0.2], [0.3, 0.3]], lumen: 400, weite: 2 }, 'light.band': { ort: [0.1, 0.1], bis: [0.9, 0.1] } },
				licht: { wohnzimmer: { ecken: [{ name: 'Lesen', regler: ['light.a', { name: 'Regale', lampen: ['light.b', 'light.c'], schalter: true }] }, { name: 'Sofa', regler: ['light.d'] }], regler: [{ name: 'Rest', lampen: ['light.e'] }, 'light.f'], ohne: ['light.g'], nebenan: ['ida', { raum: 'flur', name: 'Diele' }] } },
				grundriss: {
					wand: 0.3, spalten: [2, 1, 2], arten: { ida: 'kind' }, himmel: { norden: 5, solar: { kwp: 8, neigung: 30, nach: 's' }, wetter: 'weather.a' },
					etagen: {
						dg: { spalten: [1, 1], zeilen: ['boden_links boden_rechts', 'boden_links -'], hoehen: [1, 2] },
						keller: {
							raeume: { keller: { ...feld(0.3), text: [1, 1, 2, 1], wert: [1, 2, 2, 1], licht: [[1, 1]], wand: 0.2, hoehe: 2 }, schuppen: { ...feld(9), dach: 'quer', ziegel: 'rot', hoehe: [2, 4] }, hof: { ...feld(20), boden: true } },
							seiten: { 'cover.a': 'n', haustuer: 's' }, leer: [[1, 1, 1, 1], [3, 3, 1, 1]], fliesen: [[1, 1, 1, 1]], pflaster: [[2, 2, 1, 1]], bildschirme: [{ id: 'switch.schirm', ort: [1, 1], breite: 0.6, nach: 's' }], treppen: [{ feld: [1, 1, 1, 3], nach: 'n', stufen: 12 }], kameras: [{ id: 'camera.a', ort: [1, 1], blick: 90, weite: 4 }], maeher: [{ id: 'lawn_mower.a', ort: [1, 1], drehung: 90, karte: 2 }],
							tueren: [{ feld: [1, 0, 1, 0.3], id: 'binary_sensor.t', band: 'w', auf: 's', hoehe: [0, 2] }, { feld: [3, 0, 1, 0.3], schiebt: 'o', auf: 's' }], fenster: [{ feld: [5, 0, 1, 0.3], id: 'cover.a', fluegel: 2 }], tore: [{ feld: [7, 0, 1, 0.3], id: 'cover.tor' }], moebel: [['sofa', 1, 1, 2, 1, 's']]
						}
					}
				}
			}
		})
	);
	const DA = dazu(LEER, VOLL);
	const NIEMAND: Namen = { raum: () => undefined, geraet: () => undefined, etage: () => undefined };
	const versuch = (s: Stand, d: unknown): Stand | null => {
		try {
			return dazu(s, d as object);
		} catch (e) {
			if (e instanceof EingabeFehler) return null;
			throw e;
		}
	};
	const text = (s: Stand | null) => (s ? inhalt(datei_aus(s)) : 'abgelehnt');
	// Ohne Titel heißt ein Ablauf wie sein Name: Der Titel ändert sich, er fällt nicht weg.
	const ALLE = wege(VOLL).filter((w) => w.length > 1 && w.at(-1) !== 'titel');

	it('ist wirklich voll', () => expect(ALLE.length).toBeGreaterThan(600));
	it('mit null steht danach dasselbe da, als hätte es dort nie gestanden', { timeout: GEDULD }, () => {
		let gleich = 0;
		for (const weg of ALLE.filter((w) => !durch_liste(w))) {
			// Ohne ihre Räume gibt es die Etage nicht mehr.
			const als = /^(raeume|zeilen)$/.test(String(weg.at(-1))) && weg[2] === 'etagen' ? weg.slice(0, -1) : weg;
			const [danach, erwartet] = [text(versuch(DA, nur_null(weg))), text(versuch(LEER, ohne(VOLL, als)))];
			// An einem Gerät geht mit, was ohne dieses Feld nicht mehr stimmt. In einer Datei wäre es ein Fehler.
			if (weg[0] === 'geraete' && erwartet === 'abgelehnt') continue;
			expect(danach, weg.join(' › ')).toBe(erwartet);
			gleich++;
		}
		expect(gleich).toBeGreaterThan(300);
	});
	it('und kommt dieselbe Stelle wieder dazu, fällt nichts weg', { timeout: GEDULD }, () => {
		const falsch = ALLE.flatMap((weg) => {
			const davor = versuch(LEER, ohne(VOLL, weg));
			const l = davor ? vorschau(davor, DA, NIEMAND).weg : [];
			return l.length ? [`${weg.join(' › ')}: ${l.map((p) => `${p.titel}: ${p.neben}`).join('; ')}`] : [];
		});
		expect(falsch).toEqual([]);
	});
	it('fällt etwas weg, sagt Hus es vorher, auch tief in einem Raum, einer Liste oder einem Punkt', { timeout: GEDULD }, () => {
		const stumm = ALLE.flatMap((weg) =>
			[ohne(VOLL, weg), ...(durch_liste(weg) ? [] : [nur_null(weg)])].flatMap((d) => {
				const danach = versuch(DA, d);
				if (!danach || text(danach) === text(DA)) return [];
				const v = vorschau(DA, danach, NIEMAND);
				return v.weg.length && v.weg.every((p) => p.neben && !/undefined|\[object|null/.test(p.titel + p.neben)) ? [] : [weg.join(' › ')];
			})
		);
		expect([...new Set(stumm)]).toEqual([]);
	});
});
