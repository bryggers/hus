/**
 * Namen von Etagen und Räumen, die keine sein können (grundriss_pruefen.ts, raumlicht.ts). `__proto__` nahm Hus früher an, und danach
 * antwortete jede Seite mit 500, auch die Einstellungen und auch nach einem Neustart. Aus der Datenbank kostet so ein Eintrag nur sich selbst.
 */
import { stringify } from 'devalue';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { db } from '#lib/server/db';
import { einstellung } from '#lib/server/db/schema';
import { einrichtung_laden } from '#lib/server/einrichtung';
import { grundriss_fehler } from '#lib/server/grundriss_pruefen';
import { haus, neu_bauen } from '#lib/server/haus';
import { lichtplan_lesbar } from '#lib/server/raumlicht';
import { leeren } from './hilfe';

const LANG = 'x'.repeat(81);
const RAUM = '{"feld":[[0,0,4,3]]}';
const faelle = (id: string): [string, string, string][] => [
	['arten', 'grundriss', `{"arten":{"${id}":"bad"}}`],
	['etagen', 'grundriss', `{"etagen":{"${id}":{"raeume":{"bad":${RAUM}}}}}`],
	['raeume', 'grundriss', `{"etagen":{"eg":{"raeume":{"${id}":${RAUM}}}}}`],
	['zeilen', 'grundriss', `{"etagen":{"eg":{"zeilen":["${id} flur bad"]}}}`],
	['licht', 'licht', `{"${id}":{"ecken":[{"name":"Sofa","regler":["light.sofa"]}]}}`]
];

beforeEach(async () => {
	await leeren();
	vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

it.each([...faelle('__proto__'), ...faelle(LANG)])('%s (%s): beim Laden abgelehnt, mit einem Satz', async (_, was, wert) => {
	await expect(einrichtung_laden(`{"einstellungen":{"${was}":${wert}}}`)).rejects.toThrow(/ist kein(e Kennung| Bereich) aus Home Assistant/);
	expect(await db.select().from(einstellung)).toEqual([]);
});
it.each(faelle('__proto__'))('%s (%s): steht es schon in der Datenbank, bleibt der Rest', async (_, was, wert) => {
	await db.insert(einstellung).values({ schluessel: was, wert });
	await neu_bauen();
	// So verschickt SvelteKit die Daten einer Seite.
	expect(() => stringify(haus())).not.toThrow();
});
it('ein falscher Raum beim Licht nimmt die anderen nicht mit', () => {
	const gut = { ecken: [{ name: 'Sofa', regler: ['light.sofa'] }] };
	expect(Object.keys(lichtplan_lesbar(JSON.parse(`{"__proto__":${JSON.stringify(gut)},"wohnzimmer":${JSON.stringify(gut)}}`))!)).toEqual(['wohnzimmer']);
});
it('achtzig Zeichen und Umlaute gehen, dazu ein leeres Feld in einer Zeile', () => {
	expect(grundriss_fehler({ arten: { ['x'.repeat(80)]: 'bad', gästebad: 'wc' }, etagen: { eg: { zeilen: ['küche . bad'] } } })).toBeNull();
});
