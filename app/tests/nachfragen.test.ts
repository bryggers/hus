/** Was Hus nur vermutet und jemand einmal richtigstellen sollte (lib/server/nachfragen.ts). */
import { describe, expect, it } from 'vitest';
import type { Kandidat } from '#lib/server/ha/modell';
import { fragliche_antriebe, tuer_vorschlag, vermutete_innentueren, vermutete_oeffnungen } from '#lib/server/nachfragen';

const k = (id: string, art: Kandidat['art'], name: string, mehr: Partial<Kandidat> = {}): Kandidat => ({ id, art, name, ha_name: name, raum: 'flur', sichtbar: true, ...mehr });
const ids = (l: Kandidat[]) => l.map((x) => x.id);

it('Kontakte ohne Klasse: nur, was nach Tür oder Fenster klingt, noch nicht zu sehen ist und niemand abgelehnt hat', () => {
	const da = { sichtbar: false, ohne_klasse: 'tuer' as const };
	expect(ids(vermutete_oeffnungen([k('a', 'oeffnung', 'Haustür', da), k('b', 'oeffnung', 'KNX 4', { ...da, ohne_klasse: true }), k('c', 'oeffnung', 'Kellertür', { ...da, sichtbar: true }), k('d', 'oeffnung', 'Tür', { ...da, abgelehnt: true }), k('e', 'oeffnung', 'Fenster')]))).toEqual(['a']);
});
it('Innentüren und Antriebe, bei denen es niemand sicher weiß', () => {
	const antrieb = (weil?: NonNullable<Kandidat['antrieb']>['weil'], ist: 'tor' | 'rollladen' = 'tor') => ({ antrieb: { ist, weil, erkannt: { ist } } });
	expect(ids(vermutete_innentueren([k('a', 'oeffnung', 'Badtür', { wohl_innen: true }), k('b', 'oeffnung', 'Haustür')]))).toEqual(['a']);
	expect(ids(fragliche_antriebe([k('a', 'tor', 'Tor', antrieb('klasse')), k('b', 'tor', 'Tor', antrieb('name')), k('c', 'tor', 'Tor', antrieb('gesagt')), k('d', 'rollladen', 'Kanal', antrieb(undefined, 'rollladen')), k('e', 'licht', 'Licht'), k('f', 'rollladen', 'Rollladen Küche', antrieb('name', 'rollladen')), k('g', 'tor', 'Süd', antrieb('frueher')), k('h', 'tor', 'Links', antrieb('gruppe'))]))).toEqual(['b', 'd', 'g']);
});
describe('Die Tür zu einem Schloss', () => {
	const schloss = k('lock.h', 'schloss', 'Haustür Schloss');
	const tuer = (id: string, name: string, mehr: Partial<Kandidat> = {}) => k(id, 'oeffnung', name, { form: 'tuer', ...mehr });
	const v = (...l: Kandidat[]) => tuer_vorschlag(l, 'lock.h')?.id ?? null;
	it('ist keine Innentür, außer sie heißt wie das Schloss', () => {
		expect([v(schloss, tuer('b', 'WC-Tür', { wohl_innen: true })), v(schloss, tuer('b', 'Haustür Kontakt', { innen: true }))]).toEqual([null, null]);
		expect(tuer_vorschlag([k('lock.b', 'schloss', 'Bürotür'), tuer('b', 'Bürotür Kontakt', { wohl_innen: true })], 'lock.b')?.id).toBe('b');
	});
	it('ist die einzige im selben Raum, sonst die mit demselben Namen', () => {
		expect([v(schloss, tuer('a', 'Eingang')), v(schloss, tuer('a', 'Nebentür'), tuer('b', 'Haustür Kontakt')), v(schloss, tuer('a', 'Nebentür'), tuer('b', 'Hintertür'))]).toEqual(['a', 'b', null]);
	});
	it('nicht die einzige im Raum, wenn sie eine andere Tür meint. Ein Schloss ohne eigenen Namen nimmt sie', () => {
		const an = (name: string, ...l: Kandidat[]) => v({ ...schloss, name, ha_name: name }, ...l);
		expect([an('Hintertür', tuer('a', 'Haustür')), an('Kellertür Schloss', tuer('a', 'Garagentür')), an('Back Door Lock', tuer('a', 'Front Door Contact'))]).toEqual([null, null, null]);
		expect([an('Nuki', tuer('a', 'Haustür')), an('Hintertür', tuer('a', 'Türkontakt')), an('Smart Lock', tuer('a', 'Garage Entry')), an('Wohnungstür', tuer('a', 'Eingang'))]).toEqual(['a', 'a', 'a', 'a']);
	});
	it('nie ein Fenster, keine aus einem anderen Raum und keine, die schon zu einem anderen Schloss gehört', () => {
		expect([v(schloss, tuer('a', 'Haustür', { form: 'fenster' })), v(schloss, tuer('a', 'Haustür', { raum: 'bad' })), v(schloss, tuer('a', 'Haustür'), k('lock.n', 'schloss', 'Nebentür', { tuer: 'a' })), v(schloss, tuer('a', 'Haustür', { ohne_klasse: true }))]).toEqual([null, null, null, null]);
	});
	it('nie der Briefkasten oder der Schuhschrank daneben, außer jemand zeigt ihn in Hus', () => {
		const [kasten, schrank] = [tuer('k', 'Briefkasten', { am_geraet: true, sichtbar: false }), tuer('s', 'Schuhschrank', { am_geraet: true, sichtbar: false })];
		const nuki = { ...schloss, name: 'Nuki', ha_name: 'Nuki' };
		expect([v(nuki, kasten), v(nuki, schrank, tuer('a', 'Tür Flur')), v(nuki, { ...kasten, sichtbar: true })]).toEqual([null, 'a', 'k']);
	});
	it('„Tür“ und „Öffnung“ steht an jedem Kontakt und sagt nichts', () => {
		expect(v({ ...schloss, name: 'Tür Flur', ha_name: 'Tür Flur' }, tuer('a', 'Tür Flur Öffnung'), tuer('b', 'Tür Bad Öffnung'))).toBe('a');
	});
	it('fehlt, wenn es schon eine hat, jemand keine will oder niemand weiß, wo es hängt', () => {
		expect([v({ ...schloss, tuer: 'x' }, tuer('a', 'Haustür')), v({ ...schloss, tuer: false }, tuer('a', 'Haustür')), v({ ...schloss, raum: null }, tuer('a', 'Haustür', { raum: null })), v(tuer('a', 'Haustür'))]).toEqual([null, null, null, null]);
	});
});
