/** Was eine geladene Einrichtung nennt und es im Haus nicht gibt, und wie Hus das sagt. Durch den Server: tests/einrichtung.test.ts. */
import { describe, expect, it } from 'vitest';
import { eingelesen, fremd_text, fremd_zeile, geladen_text, zu_gross, type Fremd, type Geladen } from '#lib/geladen';
import { fremdes, nahe, type Bestand, type Inhalt } from '#lib/server/fremdes';

const gibt: Bestand = { etagen: ['eg', 'og', 'ohne'], raeume: ['wohnzimmer', 'kuche', 'flur', 'bad'], entities: new Map([['light.flur', 1], ['light.flur_1', 1], ['cover.garagentor', 1], ['sensor.tank', 1]]) };
const leer: Inhalt = { raeume: [], geraete: [], ablaeufe: [], einstellungen: [] };
const einstellung = (schluessel: string, w: unknown): Inhalt => ({ ...leer, einstellungen: [{ schluessel, wert: typeof w === 'string' ? w : JSON.stringify(w) }] });
const kurz = (l: Fremd[]) => l.map((x) => `${x.was} ${x.id}`);

describe('Was es hier nicht gibt', () => {
	it.each<[string, Inhalt, string[]]>([
		['an einem Raum', { ...leer, raeume: [{ id: 'diele', etage: 'dg', temperatur: 'sensor.weg' } as Inhalt['raeume'][number]] }, ['Etage dg', 'Raum diele', 'Entity sensor.weg']],
		['an einem Gerät', { ...leer, geraete: [{ id: 'light.weg', raum: 'diele', angaben: { tuer: 'binary_sensor.weg' } } as Inhalt['geraete'][number]] }, ['Raum diele', 'Entity light.weg', 'Entity binary_sensor.weg']],
		['an einem Ablauf', { ...leer, ablaeufe: [{ entity: 'script.weg', pruefungen: [{ soll: 'licht_aus', text: 'Unten aus', raeume: ['flur', 'diele'] }, { soll: 'zu', text: 'Tor zu', ids: ['cover.garagentor', 'cover.weg'] }] } as Inhalt['ablaeufe'][number]] }, ['Raum diele', 'Entity script.weg', 'Entity cover.weg']],
		['im Grundriss mit Maßen', einstellung('grundriss', { himmel: { norden: 1, wetter: 'weather.weg' }, etagen: { erdgeschoss: { raeume: { diele: { feld: [[0, 0, 1, 1]] }, bad: { feld: [[2, 0, 1, 1]] } }, moebel: [['sofa', 1, 1, 1, 1]], tueren: [{ feld: [0, 0, 1, 1], id: 'binary_sensor.weg' }] } } }), ['Etage erdgeschoss', 'Raum diele', 'Entity weather.weg', 'Entity binary_sensor.weg']],
		['im Grundriss in Zeilen', einstellung('grundriss', { etagen: { eg: { zeilen: ['flur - diele', 'flur bad diele'] } }, arten: { ida: 'kind' } }), ['Raum diele', 'Raum ida']],
		['im Grundriss ohne Räume, weil die Datei nur ihre Möbel und Türen nennt', einstellung('grundriss', { etagen: { eg: { moebel: [['sofa', 1, 1, 1, 1]] }, keller: { tueren: [{ feld: [0, 0, 1, 1], id: 'binary_sensor.weg' }] } } }), ['Etage keller', 'Entity binary_sensor.weg']],
		['an den Leuchten', einstellung('leuchten', { 'light.weg': { raum: 'diele', ort: [0, 0] }, 'light.flur': { ort: [0, 0] } }), ['Raum diele', 'Entity light.weg']],
		['am Licht', einstellung('licht', { diele: { nebenan: ['ida', { raum: 'bad' }], regler: [{ lampen: ['light.flur', 'light.weg'] }] } }), ['Raum diele', 'Raum ida', 'Entity light.weg']],
		['am Auto', einstellung('auto', { entity: 'sensor.weg', name: 'Kombi' }), ['Entity sensor.weg']],
		['in einer Einstellung ohne JSON', einstellung('wetter', 'weather.weg'), ['Entity weather.weg']]
	])('%s', (_, inhalt, erwartet) => {
		expect(kurz(fremdes(inhalt, gibt))).toEqual(erwartet);
	});
	it('draußen und Dach gibt es immer, und was jemand frei benennt, ist keine Entity', () => {
		expect(fremdes({ ...leer, raeume: [{ id: 'bad', etage: 'dach', name: 'wc.unten' } as Inhalt['raeume'][number]] }, gibt)).toEqual([]);
		expect(fremdes(einstellung('grundriss', { etagen: { draussen: { raeume: { flur: { feld: [[0, 0, 1, 1]] } } } } }), gibt)).toEqual([]);
		expect(fremdes(einstellung('apps', { gross: ['tv.app'], klein: [] }), gibt)).toEqual([]);
	});
	it('jedes nur einmal, und dazu, was fast genauso heißt', () => {
		expect(fremdes({ ...leer, geraete: [{ id: 'light.flurr', raum: 'kueche' }, { id: 'cover.garagentor', raum: 'kueche' }] }, gibt)).toEqual([{ was: 'Raum', id: 'kueche', nahe: 'kuche' }, { was: 'Entity', id: 'light.flurr', nahe: 'light.flur' }]);
	});
	it.each([
		['wohnzimer', 'wohnzimmer'],
		['küche', 'kuche'],
		['garage', undefined],
		['wc', undefined]
	])('zu %s passt %s', (id, erwartet) => expect(nahe(id, gibt.raeume)).toBe(erwartet));
	it('eine andere Nummer ist ein anderes Gerät, eine andere Art auch', () => {
		const alle = ['light.flur_1', 'light.flur_3', 'switch.flurr'];
		expect(['light.flur_2', 'light.flurr', 'light.flurr_3'].map((id) => nahe(id, alle))).toEqual([undefined, undefined, 'light.flur_3']);
	});
});

describe('Was Hus dazu sagt', () => {
	const p = (titel: string) => ({ titel, neben: '' });
	it.each<[string, Pick<Geladen, 'anders' | 'weg'>, string]>([
		['nur ein Grundriss', { anders: [p('Grundriss Erdgeschoss')], weg: [] }, 'Geladen: Grundriss Erdgeschoss.'],
		['mehreres', { anders: [p('3\u00a0Räume'), p('12\u00a0Geräte'), p('Grundriss Erdgeschoss')], weg: [p('Auto')] }, 'Geladen: 3\u00a0Räume, 12\u00a0Geräte, Grundriss Erdgeschoss.'],
		['es fiel nur etwas weg', { anders: [], weg: [p('Auto')] }, 'Geladen.'],
		['nichts Neues', { anders: [], weg: [] }, 'Das stand alles schon so da.']
	])('%s', (_, g, text) => expect(geladen_text(g)).toBe(text));
	it('steht unter der Liste, welche Kennungen es gibt, wo es hilft', () => {
		const gibt = { etagen: ['eg', 'og'], raeume: ['bad', 'flur'] };
		expect(fremd_text([{ was: 'Etage', id: 'erdgeschoss' }, { was: 'Raum', id: 'wohnzimer', nahe: 'wohnzimmer' }], gibt)).toBe('Vielleicht ist etwas vertippt, oder es kommt noch. Deine Etagen: eg, og.');
		expect(fremd_text([{ was: 'Raum', id: 'x' }], gibt)).toMatch(/kommt noch\. Deine Räume: bad, flur\.$/);
		expect(fremd_text(Array.from({ length: 12 }, (_, i) => ({ was: 'Entity' as const, id: `light.${i}` })), gibt)).toMatch(/^Dazu 4 weitere\. Vielleicht/);
		expect([fremd_zeile({ was: 'Raum', id: 'wohnzimer', nahe: 'wohnzimmer' }), fremd_zeile({ was: 'Entity', id: 'light.x' })]).toEqual(['Raum, vielleicht wohnzimmer', 'Entity']);
	});
	it('gelesen wird sie einmal: Sichert sie jemand im Editor noch einmal, gibt der Browser die gewählte nicht mehr heraus', async () => {
		let unberuehrt = true;
		const auf_der_platte = new File([], 'einrichtung.json', { type: 'application/json' });
		auf_der_platte.arrayBuffer = async () => {
			if (!unberuehrt) throw new DOMException('Die Datei hat sich geändert.', 'NotReadableError');
			return new TextEncoder().encode('{"raeume":{"bad":{"name":"Küche"}}}').buffer;
		};
		const datei = (await eingelesen(auf_der_platte))!;
		unberuehrt = false;
		// Einmal für die Vorschau, einmal zum Laden.
		for (const _ of [1, 2]) expect([datei.name, datei.type, await datei.text()]).toEqual(['einrichtung.json', 'application/json', '{"raeume":{"bad":{"name":"Küche"}}}']);
		expect(await eingelesen(auf_der_platte)).toBeNull();
	});
	it('zu groß ist eine Datei über 1 MB, und der Satz nennt die Grenze', () => {
		expect(zu_gross(1_000_000)).toBeNull();
		expect(zu_gross(1_000_001)).toBe('Die Datei hat 1,1\u00a0MB. Eine Einrichtung darf höchstens 1\u00a0MB groß sein.');
		expect(zu_gross(48_200_000)).toContain('48,2\u00a0MB');
	});
});
