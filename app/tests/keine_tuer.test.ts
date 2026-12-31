/**
 * Keine Tür geht verloren. „Alles zu“ darf nur dastehen, wenn wirklich alles zu ist, was
 * Home Assistant kennt und niemand ausgeblendet hat, egal wie es dort gruppiert, benannt
 * und eingeordnet ist. Erst die Fälle, die einmal falsch waren, dann gewürfelte Häuser.
 */
import { describe, expect, it } from 'vitest';
import type { Haus } from '#lib/haus';
import { LEER } from '#lib/haus';
import type { GeraetAbweichung } from '#lib/server/db/schema';
import { ablesen, bauplan, einzelne, gibt_einlass, zuhoeren, type HaZustand, type Register } from '#lib/server/ha/modell';
import { haus_json } from '#lib/server/uebersicht';
import { GEDULD, gewuerfelt, type Wuerfel } from './zufall';

type Eintrag = Register['entities'][number];
const z = (state: string, attributes: Record<string, unknown> = {}): HaZustand => ({ state, attributes, seit: 100 });
const w = (id: string, werte: Partial<GeraetAbweichung>): GeraetAbweichung => ({ id, sichtbar: null, name: null, symbol: null, raum: null, art: null, rang: null, angaben: null, ...werte });
const BEREICHE = [{ area_id: 'flur', name: 'Flur', floor_id: 'eg' }, { area_id: 'garage', name: 'Garage', floor_id: null }, { area_id: 'garten', name: 'Garten', floor_id: 'garten' }];
const ETAGEN = [{ floor_id: 'eg', name: 'Unten', level: 0 }, { floor_id: 'garten', name: 'Garten', level: -1 }];

function bauen(zustaende: Record<string, HaZustand>, entities: (Partial<Eintrag> & { entity_id: string })[] = [], abweichungen: GeraetAbweichung[] = [], mehr: Partial<Register> = {}) {
	const register: Register = { bereiche: BEREICHE, etagen: ETAGEN, geraete: [], entities, ...mehr };
	const karte = new Map(Object.entries(zustaende));
	const plan = bauplan(register, karte, { geraete: new Map(abweichungen.map((x) => [x.id, x])), raeume: new Map() });
	const haus: Haus = { ...LEER, leitung: 'ja', etagen: plan.etagen, raeume: plan.raeume, geraete: Object.fromEntries([...plan.geraete.values()].map((d) => [d.id, ablesen(d, karte)])) };
	return { plan, haus, karte, ids: [...plan.geraete.keys()], alles_zu: haus_json(haus).alles_zu };
}
const GRIFF = { options: ['closed', 'tilted', 'open'] };
const FENSTER = { device_class: 'window' };
const LADEN = { device_class: 'shutter' };

describe('Ein Fenster mit Griff und Kontakt', () => {
	const beide = { 'sensor.griff': z('open', GRIFF), 'binary_sensor.kontakt': z('on', FENSTER) };
	const e = (id: string, mehr: Partial<Eintrag> = {}) => ({ entity_id: id, device_id: 'd', area_id: 'flur', ...mehr });
	it('bleibt stehen, wenn jemand den Griff in Home Assistant ausgeblendet hat: Dann zählt der Kontakt', () => {
		expect(bauen(beide, [e('sensor.griff'), e('binary_sensor.kontakt')]).ids).toEqual(['sensor.griff']);
		for (const wie of [{ hidden_by: 'user' }, { entity_category: 'diagnostic' }]) {
			const b = bauen(beide, [e('sensor.griff', wie), e('binary_sensor.kontakt')]);
			expect([b.ids, b.alles_zu], JSON.stringify(wie)).toEqual([['binary_sensor.kontakt'], false]);
		}
	});
	it('steht einmal da, wenn jemand den Griff in Home Assistant ausgeblendet und in Hus wieder eingeblendet hat', () => {
		expect(bauen(beide, [e('sensor.griff', { hidden_by: 'user' }), e('binary_sensor.kontakt')], [w('sensor.griff', { sichtbar: true })]).ids).toEqual(['sensor.griff']);
	});
	it('fehlt ganz, wenn jemand den Griff in Hus ausgeblendet hat: Das hat Hus bestätigen lassen', () => {
		expect(bauen(beide, [e('sensor.griff'), e('binary_sensor.kontakt')], [w('sensor.griff', { sichtbar: false })]).ids).toEqual([]);
	});
});

describe('Eine Gruppe', () => {
	const e = (id: string, mehr: Partial<Eintrag> = {}) => ({ entity_id: id, area_id: 'garage', ...mehr });
	it('die in Home Assistant ausgeblendet ist, nimmt ihre Tore nicht mit', () => {
		const tor = { device_class: 'garage' };
		const zustaende = { 'cover.tor': z('open', { entity_id: ['cover.tor_1', 'cover.tor_2'] }), 'cover.tor_1': z('open', tor), 'cover.tor_2': z('closed', tor) };
		expect(bauen(zustaende, ['cover.tor', 'cover.tor_1', 'cover.tor_2'].map((x) => e(x))).ids).toEqual(['cover.tor']);
		const b = bauen(zustaende, [e('cover.tor', { hidden_by: 'user' }), e('cover.tor_1'), e('cover.tor_2')]);
		expect([b.ids, b.alles_zu]).toEqual([['cover.tor_1', 'cover.tor_2'], false]);
	});
	it('mit einem Kontakt, den Hus für sich nicht erkennt, bleibt stehen: Sonst sähe niemand, dass er offen ist', () => {
		const zustaende = { 'binary_sensor.fenster_unten': z('on', { ...FENSTER, entity_id: ['binary_sensor.a', 'binary_sensor.b', 'binary_sensor.abgebaut'] }), 'binary_sensor.a': z('off', FENSTER), 'binary_sensor.b': z('on') };
		const b = bauen(zustaende);
		expect([b.ids.sort(), b.alles_zu]).toEqual([['binary_sensor.a', 'binary_sensor.fenster_unten'], false]);
		// Kennt Hus jeden für sich, braucht es die Gruppe nicht.
		const bekannt = { ...zustaende, 'binary_sensor.b': z('on', FENSTER) };
		expect(bauen(bekannt).ids.sort()).toEqual(['binary_sensor.a', 'binary_sensor.b']);
		// Blendet Home Assistant einen davon aus, steht er nur noch in ihr.
		expect(bauen(bekannt, [e('binary_sensor.b', { hidden_by: 'user' })]).ids.sort()).toEqual(['binary_sensor.a', 'binary_sensor.fenster_unten']);
		// Hat ihn jemand in Hus ausgeblendet, ist das so gewollt und bestätigt.
		expect(bauen(bekannt, [], [w('binary_sensor.b', { sichtbar: false })]).ids).toEqual(['binary_sensor.a']);
	});
	it('bleibt auch stehen, wenn eine Szene das Tor oder den Kontakt nennt, der nur in ihr steckt: Ob er offen ist, sagt die Szene nicht', () => {
		const szene = { 'scene.nacht': z('x', { entity_id: ['cover.tor_rechts', 'binary_sensor.b', 'light.a'] }) };
		const tor = { device_class: 'garage' };
		const tore = { 'cover.tore': z('open', { entity_id: ['cover.tor_links', 'cover.tor_rechts'] }), 'cover.tor_links': z('closed', tor), 'cover.tor_rechts': z('open', tor), ...szene };
		const a = bauen(tore, [e('scene.nacht'), e('cover.tore'), e('cover.tor_links'), e('cover.tor_rechts', { hidden_by: 'user' })]);
		expect([a.ids.sort(), a.alles_zu]).toEqual([['cover.tor_links', 'cover.tore', 'scene.nacht'], false]);
		const b = bauen({ 'binary_sensor.fenster_unten': z('on', { ...FENSTER, entity_id: ['binary_sensor.a', 'binary_sensor.b'] }), 'binary_sensor.a': z('off', FENSTER), 'binary_sensor.b': z('on'), ...szene }, [e('scene.nacht')]);
		expect([b.ids.sort(), b.alles_zu]).toEqual([['binary_sensor.a', 'binary_sensor.fenster_unten', 'scene.nacht'], false]);
	});
	it('kommt nicht noch dazu, wenn jemand den Kontakt, den Home Assistant ausblendet, in Hus wieder eingeblendet hat', () => {
		const zustaende = { 'binary_sensor.fenster_unten': z('on', { ...FENSTER, entity_id: ['binary_sensor.a', 'binary_sensor.b'] }), 'binary_sensor.a': z('off', FENSTER), 'binary_sensor.b': z('on', FENSTER) };
		expect(bauen(zustaende, [e('binary_sensor.b', { hidden_by: 'user' })], [w('binary_sensor.b', { sichtbar: true })]).ids.sort()).toEqual(['binary_sensor.a', 'binary_sensor.b']);
	});
	it('wird durch einen Rollladen, den Home Assistant ausblendet, kein zweites Tor', () => {
		const zustaende = { 'cover.alle': z('open', { entity_id: ['cover.rollladen', 'cover.tor'] }), 'cover.rollladen': z('open', LADEN), 'cover.tor': z('closed', { device_class: 'garage' }) };
		const b = bauen(zustaende, [e('cover.alle'), e('cover.tor'), e('cover.rollladen', { hidden_by: 'user' })]);
		expect([b.ids, b.alles_zu]).toEqual([['cover.tor'], true]);
	});
	it('die jemand selbst ein Tor nennt, bleibt eins, auch wenn Home Assistant einen ihrer Antriebe für einen Rollladen hält', () => {
		const zustaende = { 'cover.tore': z('open', { entity_id: ['cover.a', 'cover.b'] }), 'cover.a': z('closed', { device_class: 'garage' }), 'cover.b': z('open') };
		const b = bauen(zustaende, ['cover.tore', 'cover.a', 'cover.b'].map((x) => e(x)), [w('cover.tore', { art: 'tor' })]);
		expect([b.ids.includes('cover.tore'), b.alles_zu]).toEqual([true, false]);
	});
	it('aus Kontakten, neben denen ein Griff sitzt, kommt nicht noch dazu', () => {
		const zustaende = { 'binary_sensor.alle': z('on', { ...FENSTER, entity_id: ['binary_sensor.a', 'binary_sensor.b'] }), 'binary_sensor.a': z('off', FENSTER), 'binary_sensor.b': z('on', FENSTER), 'sensor.b': z('open', GRIFF) };
		expect(bauen(zustaende, [e('sensor.b', { device_id: 'd' }), e('binary_sensor.b', { device_id: 'd' })]).ids.sort()).toEqual(['binary_sensor.a', 'sensor.b']);
	});
	it('aus Rollläden und einem Tor ist kein weiteres Tor, wenn beide für sich dastehen', () => {
		const b = bauen({ 'cover.alle': z('open', { entity_id: ['cover.rollladen', 'cover.tor'] }), 'cover.rollladen': z('open', LADEN), 'cover.tor': z('closed', { device_class: 'garage' }) }, ['cover.alle', 'cover.rollladen', 'cover.tor'].map((x) => e(x)));
		expect([b.ids.sort(), b.alles_zu]).toEqual([['cover.rollladen', 'cover.tor'], true]);
	});
});

describe('Etagen', () => {
	it('heißen verschieden, auch wenn jemand „Dach“ oder „Draußen“ in Home Assistant umbenannt hat: Die Kennung bleibt dort die alte', () => {
		const lampe = (id: string, area_id: string) => ({ entity_id: id, area_id });
		const bereiche = [{ area_id: 'a', name: 'Studio', floor_id: 'dach' }, { area_id: 'b', name: 'Küche', floor_id: 'draussen' }, { area_id: 'c', name: 'Bad', floor_id: 'ohne' }, { area_id: 'd', name: 'Garten', floor_id: null }, { area_id: 'e', name: 'Keller', floor_id: null }];
		const { plan } = bauen(Object.fromEntries('abcde'.split('').map((x) => [`light.${x}`, z('on')])), 'abcde'.split('').map((x) => lampe(`light.${x}`, x)), [], { bereiche, etagen: [{ floor_id: 'dach', name: 'Zweiter Stock', level: 2 }, { floor_id: 'draussen', name: 'Erdgeschoss', level: 0 }, { floor_id: 'ohne', name: 'Mitte', level: 1 }] });
		const ids = plan.etagen.map((x) => x.id);
		expect(new Set(ids).size).toBe(ids.length);
		const etage = (raum: string) => plan.etagen.find((x) => x.id === plan.raeume.find((r) => r.id === raum)!.etage)!;
		expect(['a', 'b', 'c', 'd', 'e'].map((r) => etage(r).name)).toEqual(['Zweiter Stock', 'Erdgeschoss', 'Mitte', 'Draußen', 'Ohne Etage']);
	});
});

describe('Zuhören', () => {
	it('muss Hus auch einer Gruppe aus Schaltern, die es nicht zeigt: In einer Szene steckt sie vielleicht, und morgen der Türöffner in ihr', () => {
		const { plan } = bauen({ 'scene.kino': z('x', { entity_id: ['switch.gruppe'] }), 'switch.gruppe': z('off', { entity_id: ['switch.a'] }), 'switch.a': z('off'), 'switch.b': z('off') });
		expect(zuhoeren(plan)).toContain('switch.gruppe');
		expect(zuhoeren(plan)).not.toContain('switch.b');
	});
	it('auch, wenn sie gerade fehlt, weil dort jemand die YAML neu lädt, für sich oder in einer anderen Gruppe', () => {
		const { plan } = bauen({ 'scene.kino': z('x', { entity_id: ['switch.gruppe', 'switch.aussen', 'light.a'] }), 'switch.aussen': z('off', { entity_id: ['switch.innen', 'switch.a'] }), 'switch.a': z('off') });
		expect(zuhoeren(plan)).toEqual(expect.arrayContaining(['switch.gruppe', 'switch.innen']));
		for (const id of ['switch.a', 'light.a']) expect(zuhoeren(plan), id).not.toContain(id);
	});
	it('und einer Gruppe aus Kontakten, die Hus nicht zeigt: Kommt einer hinein, den Hus für sich nicht erkennt, sagt nur sie, dass er offen ist', () => {
		const b = bauen({ 'binary_sensor.fenster': z('off', { ...FENSTER, entity_id: ['binary_sensor.a'] }), 'binary_sensor.a': z('off', FENSTER) });
		expect(b.ids).toEqual(['binary_sensor.a']);
		expect(zuhoeren(b.plan)).toContain('binary_sensor.fenster');
	});
});

/* ------------------------------------------------------------------ */
/* Gewürfelte Häuser                                                    */
/* ------------------------------------------------------------------ */

const OFFEN = new Set(['on', 'open', 'tilted', 'opening', 'closing']);

function wuerfeln(r: Wuerfel) {
	const zustaende: Record<string, HaZustand> = {};
	const entities: Eintrag[] = [];
	const geraete: Register['geraete'] = [];
	const abweichungen: GeraetAbweichung[] = [];
	const raum = () => r.eins([null, 'flur', 'garage', 'garten', 'gibt_es_nicht']);
	const kontakt = () => (r.mal(0.12) ? r.eins(['unavailable', 'unknown']) : r.mal(0.15) ? 'on' : 'off');
	const antrieb = () => (r.mal(0.12) ? r.eins(['unavailable', 'unknown']) : r.mal(0.2) ? r.eins(['open', 'opening', 'closing']) : 'closed');
	const eintragen = (entity_id: string, mehr: Partial<Eintrag> = {}) => entities.push({ entity_id, area_id: raum(), device_id: null, hidden_by: r.mal(0.1) ? 'user' : null, entity_category: r.mal(0.05) ? 'diagnostic' : null, ...mehr });
	/** Jede Öffnung mit einem Namen, manche heißen wie ihre Gruppe. */
	const kontakte: string[] = [];
	const tore: string[] = [];
	for (let i = 0; i < r.ganz(1, 6); i++) {
		const id = `binary_sensor.fenster_${r.eins(['a', 'b'])}_${i}`;
		zustaende[id] = z(kontakt(), r.mal(0.15) ? {} : { device_class: r.eins(['window', 'door', 'opening']) });
		eintragen(id);
		kontakte.push(id);
	}
	for (let i = 0; i < r.ganz(0, 3); i++) {
		// Griff und Kontakt am selben Gerät erzählen dasselbe.
		const stellung = r.eins(['closed', 'closed', 'tilted', 'open', 'unavailable']);
		geraete.push({ id: `d${i}`, area_id: raum() });
		zustaende[`sensor.griff_${i}`] = z(stellung, GRIFF);
		zustaende[`binary_sensor.griff_${i}`] = z(stellung === 'unavailable' ? stellung : stellung === 'closed' ? 'off' : 'on', FENSTER);
		for (const id of [`sensor.griff_${i}`, `binary_sensor.griff_${i}`]) eintragen(id, { area_id: null, device_id: `d${i}` });
		kontakte.push(`binary_sensor.griff_${i}`);
	}
	for (let i = 0; i < r.ganz(0, 4); i++) {
		const id = `cover.${r.eins(['tor', 'laden'])}_${i}`;
		// Mancher ist ein Fenster oder eine Markise, und mancher meldet sich nicht zurück.
		zustaende[id] = z(antrieb(), { device_class: r.eins(['garage', 'gate', 'door', 'shutter', 'window', 'awning', undefined]), ...(r.mal(0.15) ? { assumed_state: true } : {}) });
		eintragen(id);
		tore.push(id);
	}
	for (let i = 0; i < r.ganz(0, 2); i++) {
		// Ein Schloss mit seinem Türkontakt, wie bei Nuki. Den blendet mancher aus.
		zustaende[`lock.s_${i}`] = z(r.eins(['locked', 'unlocked', 'unavailable']), r.mal(0.2) ? { assumed_state: true } : {});
		zustaende[`binary_sensor.s_${i}`] = z(kontakt(), { device_class: 'door' });
		for (const id of [`lock.s_${i}`, `binary_sensor.s_${i}`]) eintragen(id, { device_id: `s${i}` });
		if (r.mal(0.3)) abweichungen.push(w(`binary_sensor.s_${i}`, { sichtbar: false }));
	}
	/** Gruppen rechnet Home Assistant so: offen, wenn eins offen ist, und stumm erst, wenn sich keins meldet. Den Mitgliedern fehlt manchmal eins, das es nicht mehr gibt. */
	const gruppe = (id: string, l: string[], attributes: Record<string, unknown>, auf: string, zu: string) => {
		const da = l.map((x) => zustaende[x]?.state).filter((x) => x && x !== 'unavailable' && x !== 'unknown');
		zustaende[id] = z(!da.length ? 'unavailable' : da.some((x) => OFFEN.has(x)) ? auf : zu, { ...attributes, entity_id: r.mal(0.2) ? [...l, `${id.split('.')[0]}.abgebaut`] : l });
		eintragen(id);
	};
	for (const name of ['fenster_a', 'fenster_b', 'alle']) {
		const l = r.einige(kontakte.filter((x) => name === 'alle' || x.startsWith(`binary_sensor.${name}`)), 0.7);
		if (l.length && r.mal(0.6)) gruppe(`binary_sensor.${name}`, l, FENSTER, 'on', 'off');
	}
	for (const name of ['tor', 'laden', 'beide']) {
		const l = r.einige(tore.filter((x) => name === 'beide' || x.startsWith(`cover.${name}`)), 0.8);
		if (l.length && r.mal(0.6)) (gruppe(`cover.${name}`, l, r.mal(0.25) ? { device_class: r.eins(['garage', 'shutter']) } : {}, 'open', 'closed'), r.mal(0.5) && tore.push(`cover.${name}`));
	}
	// Szenen nennen, was sie schalten, und oft das ganze Gerät mit seinen Kontakten.
	for (let i = 0; i < r.ganz(0, 2); i++) zustaende[`scene.s${i}`] = z('x', { entity_id: r.einige([...kontakte, ...tore, 'light.a'], 0.4) });
	for (const id of Object.keys(zustaende)) {
		if (r.mal(0.1)) abweichungen.push(w(id, { sichtbar: r.eins([null, true]), name: r.eins([null, 'Anders']), raum: r.eins([null, 'flur', 'gibt_es_nicht']), art: id.startsWith('cover.') && r.mal(0.4) ? 'tor' : null }));
	}
	return { zustaende, entities, geraete, abweichungen };
}

describe('Gewürfelte Häuser', () => {
	const TOR = new Set(['garage', 'gate', 'door', 'window']);
	it('sagen nie „Alles zu“, solange etwas offen ist, von dem Home Assistant weiß', { timeout: GEDULD }, () =>
		gewuerfelt(1000, (r) => {
			const { zustaende, entities, geraete, abweichungen } = wuerfeln(r);
			const b = bauen(zustaende, entities, abweichungen, { geraete });
			const eintrag = new Map(entities.map((x) => [x.entity_id, x]));
			const gesagt = new Map(abweichungen.map((x) => [x.id, x]));
			const zu_sehen = (id: string) => !eintrag.get(id)?.hidden_by && !eintrag.get(id)?.entity_category;
			const offen = Object.entries(zustaende).filter(
				([id, x]) => OFFEN.has(x.state) && zu_sehen(id) && (id.startsWith('sensor.') || (id.startsWith('binary_sensor.') && x.attributes.device_class) || (id.startsWith('cover.') && (TOR.has(String(x.attributes.device_class)) || gesagt.get(id)?.art === 'tor')))
			);
			if (!b.alles_zu) return;
			const verborgen = (id: string) => gesagt.get(id)?.sichtbar === false;
			expect(offen.map(([id]) => id).filter((id) => !verborgen(id)), `Hus zeigt ${b.ids}`).toEqual([]);
			// Auch keine, die nur noch ihr Schloss kennt.
			for (const id of b.ids.filter((x) => x.startsWith('lock.'))) expect(OFFEN.has(zustaende[id.replace('lock', 'binary_sensor')].state), id).toBe(false);
			// Und kein Tor, dessen Stand Home Assistant nur annimmt.
			expect(Object.entries(zustaende).filter(([id, x]) => x.attributes.assumed_state && TOR.has(String(x.attributes.device_class)) && zu_sehen(id)).map(([id]) => id), 'nur angenommen').toEqual([]);
			// Und sagt Hus „Alles zu“, meldet sich auch alles, was es zeigt, bis ins letzte Glied.
			const gezeigt = b.ids.filter((id) => ['tor', 'oeffnung'].includes(b.plan.geraete.get(id)!.art)).flatMap((id) => einzelne(id, b.karte));
			expect(gezeigt.filter((x) => !['closed', 'off', undefined].includes(b.karte.get(x)?.state)), 'meldet sich nicht').toEqual([]);
		}));
	it('zeigen, was Einlass gibt, nie als etwas, das ohne Face ID ginge', { timeout: GEDULD }, () =>
		gewuerfelt(1000, (r) => {
			const { zustaende, entities, geraete, abweichungen } = wuerfeln(r);
			const b = bauen(zustaende, entities, abweichungen, { geraete });
			for (const g of Object.values(b.haus.geraete)) if (g.vermutet) expect([g.stand === 'zu', g.zu === true], g.id).toEqual([false, false]);
			const l = [...b.plan.geraete.values()];
			const blind = l.filter((d) => (b.plan.einlass(d.id) ? !['tor', 'schloss', 'szene'].includes(d.art) : gibt_einlass(d.id, b.karte)));
			expect(blind.map((d) => `${d.id} ist ${d.art}`)).toEqual([]);
			// Kein Raum ohne Etage, keine Etage doppelt, kein Gerät ohne Namen.
			const etagen = b.plan.etagen.map((x) => x.id);
			expect([b.plan.raeume.every((x) => etagen.includes(x.etage)), new Set(etagen).size === etagen.length, l.every((d) => d.name && d.lang && d.symbol)]).toEqual([true, true, true]);
		}));
});
