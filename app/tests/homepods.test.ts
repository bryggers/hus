import { describe, expect, it } from 'vitest';
import { ablesen, bauplan, zuhoeren, type HaZustand, type Register } from '#lib/server/ha/modell';
import { planen } from '#lib/server/plan';
import { aenderung_fuer_die_wand, fuer_die_wand } from '#lib/server/fuer_die_wand';
import { raum_stand, raum_zeile } from '#lib/hausbild';
import { vorab } from '#lib/vorab';
import { drin, umriss, waende } from '#lib/flaechen';
import { musikorte, passt, schallfeld } from '#lib/musik';
import { blatt_mit } from '#lib/raumplan';
import { h, r } from './hilfe';

const id = 'media_player.studio';
const zweiter = 'media_player.radio';
const raum = r('studio', { name: 'Studio' });
const register: Register = {
	bereiche: [{ area_id: 'studio', name: 'Studio', floor_id: 'eg' }],
	etagen: [{ floor_id: 'eg', name: 'EG' }],
	geraete: [{ id: 'mini', model: 'HomePod Mini', area_id: 'studio' }, { id: 'radio', model: 'HomePod Mini', area_id: 'studio' }],
	entities: [{ entity_id: id, device_id: 'mini', platform: 'apple_tv' }, { entity_id: zweiter, device_id: 'radio', platform: 'music_assistant' }]
};
const z = (state: string, a = {}): HaZustand => ({ state, seit: 100, attributes: { supported_features: 448439, friendly_name: 'Studio', ...a } });
const stand = (pod: HaZustand, radio = z('idle')) => new Map([[id, pod], [zweiter, radio]]);
const plan = bauplan(register, stand(z('idle')), { raeume: new Map(), geraete: new Map([[id, { id, art: null, sichtbar: null, rang: null, name: null, symbol: null, raum: null, angaben: { musik_assistant: zweiter, platz: [2, 1], radius: 3.2 } }]]) });
const lesen = (pod: HaZustand, radio?: HaZustand) => ablesen(plan.geraete.get(id)!, stand(pod, radio));
const haus = (pod: HaZustand, radio?: HaZustand) => h([lesen(pod, radio)], [raum], { etagen: [{ id: 'eg', name: 'EG', art: 'haus', rang: 0 }] });
const titel = { media_title: 'Am Deich', media_artist: 'Die Insel', volume_level: 0.153 };

describe('Ein HomePod mit zwei Meldungen', () => {
	it('steht einmal im richtigen Raum und hört auf beide Kennungen', () => {
		expect([...plan.geraete.keys()]).toEqual([id]);
		expect(plan.geraete.get(id)).toMatchObject({ art: 'homepod', raum: 'studio' });
		expect(zuhoeren(plan)).toEqual(expect.arrayContaining([id, zweiter]));
	});
	it('erkennt einen stummen HomePod auch ohne Angaben zu den Tasten', () => {
		const p = bauplan(register, stand(z('unavailable', { supported_features: 0 })), { raeume: new Map(), geraete: new Map() });
		expect(p.geraete.get(id)?.art).toBe('homepod');
		expect(ablesen(p.geraete.get(id)!, stand(z('unavailable'))).weg).toBe(true);
	});
	it('nimmt als zweite Quelle nur einen Player von Music Assistant', () => {
		const fremd = { ...register, entities: register.entities.map((e) => e.entity_id === zweiter ? { ...e, platform: 'sonos' } : e) };
		const zustaende = stand(z('idle'), z('playing', titel));
		const p = bauplan(fremd, zustaende, { raeume: new Map(), geraete: new Map([[id, { id, art: null, sichtbar: null, rang: null, name: null, symbol: null, raum: null, angaben: { musik_assistant: zweiter } }]]) });
		expect(zuhoeren(p)).not.toContain(zweiter);
		expect(ablesen(p.geraete.get(id)!, zustaende).an).toBe(false);
	});
	it('zeigt beim Laden keinen alten Titel und verwechselt die stumme Wiedergabe nicht mit Pause', () => {
		const laedt = lesen(z('paused', titel), z('buffering', titel));
		expect(laedt.musik?.laedt).toBe(true);
		expect(laedt.text).toBeUndefined();
		expect(lesen(z('playing', { ...titel, is_volume_muted: true }))).toMatchObject({ an: true, musik: { stumm: true, pause: false } });
	});
	it('hält den ruhenden zweiten Eintrag nicht für einen erreichbaren Lautsprecher', () => {
		expect(lesen(z('unavailable'), z('idle', titel)).weg).toBe(true);
		expect(lesen(z('unknown'), z('off')).weg).toBe(true);
		expect(lesen(z('off', titel)).musik?.tasten).toEqual([]);
	});
	it('zeichnet nur die laufende Wiedergabe am gewählten Platz und findet nach einem Umbau wieder Platz im Zimmer', () => {
		const x = haus(z('playing'));
		const zimmer = blatt_mit(x, 'studio')!.zimmer.find((a) => a.raum?.id === 'studio')!;
		expect(musikorte(x, zimmer)).toEqual([{ id, ort: [2, 1], radius: 3.2 }]);
		x.geraete[id].platz = [450, 450];
		const [neu] = musikorte(x, zimmer);
		expect(passt(zimmer, neu.ort)).toBe(true);
		if (zimmer.text) expect(drin(zimmer.text, neu.ort)).toBe(false);
		expect(musikorte(haus(z('paused')), zimmer)).toHaveLength(0);
	});
	it('ändert den Plan erst, wenn der HomePod die Pause bestätigt', () => {
		const x = haus(z('playing'));
		const pause = vorab(x, { id, was: 'pause' })[id];
		expect(pause.werte.an).toBeUndefined();
		expect(pause.fertig(x.geraete[id])).toBe(false);
		expect(pause.fertig(lesen(z('paused')))).toBe(true);
	});
	it('zeigt Musik auch ohne Titel und nur während der Wiedergabe', () => {
		expect(raum_stand(haus(z('playing')), raum).vorlesen).toContain('Musik läuft');
		expect(raum_zeile(haus(z('playing')), raum)).toContainEqual({ text: 'Musik läuft' });
		for (const s of ['paused', 'idle', 'off', 'buffering', 'unknown', 'unavailable']) {
			expect(raum_stand(haus(z(s, titel)), raum).vorlesen, s).not.toContain('Musik läuft');
		}
		expect(lesen(z('idle', titel)).text).toBeUndefined();
		expect(lesen(z('paused', titel))).toMatchObject({ an: false, text: 'Am Deich · Die Insel', musik: { pause: true, lautstaerke: 15 } });
	});
	it('zeigt nach einem Verbindungsabbruch keine laufende Musik mehr', () => {
		expect(raum_stand({ ...haus(z('playing')), leitung: 'getrennt' }, raum).vorlesen).not.toContain('Musik läuft');
	});
	it('nutzt die laufende Quelle, bei Gleichstand den HomePod und schaltet jeweils nur einmal', () => {
		const aktiv = z('playing', titel);
		for (const [a, b, ziel] of [[aktiv, aktiv, id], [aktiv, z('paused'), id], [z('idle'), aktiv, zweiter], [z('unavailable'), aktiv, zweiter]] as const) {
			const x = haus(a, b);
			expect(x.geraete[id]).toMatchObject({ an: true, weg: false, text: 'Am Deich · Die Insel' });
			expect(planen(x, 'alles', { id, was: 'pause', text: 'media_player.fremd' }).rufe).toEqual([{ domain: 'media_player', service: 'media_pause', ziel: [ziel] }]);
		}
	});
	it('verwechselt die letzte Meldung von Music Assistant nicht mit dem nächsten Titel', () => {
		expect(lesen(z('playing'), z('paused', titel)).text).toBeUndefined();
		expect(lesen(z('playing'), z('playing', titel)).text).toBe('Am Deich · Die Insel');
	});
	it('gibt an die Wand nur das Zeichen, auch bei einer Änderung', () => {
		const x = haus(z('idle'), z('playing', titel));
		for (const g of [fuer_die_wand(x).geraete[id], aenderung_fuer_die_wand({ geraete: [x.geraete[id]] }, x)?.geraete?.[0]]) {
			expect(g).toMatchObject({ an: true, platz: [2, 1], radius: 3.2 });
			expect(g?.musik).toBeUndefined();
			expect(g?.text).toBeUndefined();
			expect(JSON.stringify(g)).not.toContain(zweiter);
		}
	});
});

describe('Die Tasten am HomePod', () => {
	it('setzt nur nach einer Pause fort und pausiert nur, solange etwas läuft', () => {
		expect(planen(haus(z('paused')), 'alles', { id, was: 'fortsetzen' }).rufe[0].service).toBe('media_play');
		expect(() => planen(haus(z('idle')), 'alles', { id, was: 'fortsetzen' })).toThrow();
		expect(() => planen(haus(z('paused')), 'alles', { id, was: 'pause' })).toThrow();
	});
	it('ändert die Lautstärke um fünf Punkte bis zur Grenze, unabhängig von mitgeschickten Werten', () => {
		const laut = (volume_level: number, was: string) => planen(haus(z('playing', { volume_level })), 'alles', { id, was, wert: 100 }).rufe[0];
		expect(laut(0.15, 'lauter')).toEqual({ domain: 'media_player', service: 'volume_set', ziel: [id], daten: { volume_level: 0.2 } });
		expect(laut(0.98, 'lauter').daten).toEqual({ volume_level: 1 });
		expect(laut(0.02, 'leiser').daten).toEqual({ volume_level: 0 });
		expect(() => laut(NaN, 'lauter')).toThrow();
		expect(() => laut(0, 'leiser')).toThrow();
	});
	it('lässt nur unterstützte Tasten und keine Dienste aus der Anfrage durch', () => {
		const x = haus(z('playing', { supported_features: 32, volume_level: 0.2 }));
		expect(planen(x, 'alles', { id, was: 'naechster' }).rufe[0].service).toBe('media_next_track');
		for (const was of ['pause', 'voriger', 'lauter', 'turn_on', 'app', 'taste', 'toString', 'media_play']) expect(() => planen(x, 'alles', { id, was })).toThrow();
	});
	it('beachtet Rolle und die Einstellung für Musik', () => {
		const x = haus(z('playing'));
		for (const rolle of ['kind', 'anzeige'] as const) expect(() => planen(x, rolle, { id, was: 'pause' })).toThrow();
		expect(() => planen({ ...x, nur_zeigen: ['musik'] }, 'alles', { id, was: 'pause' })).toThrow();
	});
});

describe('Schall im Grundriss', () => {
	it('endet an der ersten Wand und reicht in einem L nicht um die Ecke', () => {
		const l = umriss([[0, 0, 6, 2], [0, 2, 2, 4]])!;
		const feld = schallfeld(waende([l]), [4, 1]);
		// Die Gerade durch die Innenecke (2, 2) trifft die linke Wand bei (0, 3).
		expect(feld).toContainEqual([2, 2]);
		expect(feld).toContainEqual([0, 3]);
		expect(Math.max(...feld.map(([, y]) => y))).toBe(3);
	});
	it('sieht zwischen den Teilen desselben Raums keine Wand', () => {
		const u = umriss([[0, 0, 2, 2], [2, 0, 3, 2]])!;
		expect(schallfeld(waende([u]), [1, 1])).toContainEqual([5, 2]);
	});
	it('bleibt auch im schmalen Durchgang eines U auf dem sichtbaren Boden', () => {
		const u = umriss([[0, 0, 2, 4], [2, 3, 1, 1], [3, 0, 2, 4]])!;
		const feld = schallfeld(waende([u]), [1, 3]);
		expect(feld.flat().every(Number.isFinite)).toBe(true);
		expect(feld).toContainEqual([5, 3]);
		expect(feld).not.toContainEqual([5, 0]);
	});
	it('reicht ohne Wand dazwischen in den nächsten Raum, mit Wand nicht', () => {
		const flur = umriss([[1, 0, 2, 3]])!;
		const wohnen = (y: number) => umriss([[0, y, 6, 3]])!;
		const offen = schallfeld(waende([flur, wohnen(3)]), [2, 2]);
		expect(Math.max(...offen.map(([, y]) => y))).toBe(6);
		// Neben der Öffnung steht die Wand noch: Die Gerade durch ihre Ecke (3, 3) begrenzt das Feld.
		expect(offen).toContainEqual([3, 3]);
		expect(offen).toContainEqual([6, 6]);
		expect(offen).not.toContainEqual([6, 3]);
		expect(Math.max(...schallfeld(waende([flur, wohnen(3.1)]), [2, 2]).map(([, y]) => y))).toBe(3);
	});
	it('findet durch einen Zentimeter Spalt zwischen offenen Räumen nicht hinaus', () => {
		const feld = schallfeld(waende([umriss([[1, 0, 2, 3]])!, umriss([[0, 3.01, 6, 3]])!]), [2, 2.99]);
		expect(Math.max(...feld.map(([, y]) => y))).toBe(6.01);
		expect(feld.every(([x]) => x >= 0 && x <= 6)).toBe(true);
	});
});
