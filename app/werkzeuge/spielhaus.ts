/**
 * Ein nachgespieltes Home Assistant mit einem erfundenen Haushalt, zum
 * Entwickeln und für die Tests. Es spricht den Teil der WebSocket-
 * Schnittstelle, den Hus benutzt, und verhält sich dabei wie ein Haus:
 * Rollläden brauchen Zeit, das Schloss auch, und eine Lampe in der Garage
 * antwortet nie. Zwei Kameras liefern gemalte Bilder, ein Livebild können sie nicht. Im Garten
 * fährt ein Mähroboter (spielmaeher.ts), und auf Wunsch ist Pleje eingerichtet (spielpleje.ts).
 *
 *   node --experimental-strip-types werkzeuge/spielhaus.ts [abend] [fremd] [geraete] [stumm] [speicher|ohne-sonne] [--port=8124] [--version=2022.3.0] [--sperrt-ab=3] [--vergisst=config/device_registry/list]
 *
 * `geraete`: dazu Klimaanlage, Saugroboter, Melder, Alarmanlage und fremde Fernseher. Mit `wasser`, `rauch` oder `alarm` schlägt etwas an,
 * mit `saugt` oder `klemmt` ist der Roboter unterwegs. `stumm`: Von Kontakten und Lampen kommt nichts. `--sperrt-ab`: Nach so vielen
 * falschen Anmeldungen weist es alles ab (403), mit 0 gleich. `--vergisst`: Nach einer halben Minute kennt es diese Frage nicht mehr, und in
 * seinem Register ändert sich etwas.
 *
 *   HA_URL=http://127.0.0.1:8124 HA_TOKEN=spielhaus
 */
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { crc32, deflateSync } from 'node:zlib';
import { WebSocketServer, type WebSocket } from 'ws';
import { RASMUS, spielmaeher, type Lage, type Spielmaeher } from './spielmaeher.ts';
import { spielpleje, type Spielpleje } from './spielpleje.ts';

export const TOKEN = 'spielhaus';
type Zustand = { last_reported?: string; state: string; attributes: Record<string, unknown>; seit: number };
type Eintrag = { entity_id: string; area_id: string | null; device_id: string | null; platform: string; config_entry_id: string | null; entity_category: string | null; hidden_by: 'user' | 'integration' | null; disabled_by: null; options?: Record<string, unknown>; labels?: string[] };
type Tageszeit = 'tag' | 'abend' | 'weg';
/** Seit wann Home Assistant das kann, aus seinem Quelltext. Mit einer älteren `version` kennt das Spielhaus es auch nicht. */
const SEIT: Record<string, string> = {
	subscribe_entities: '2022.4', 'history/history_during_period': '2022.6', 'logbook/get_events': '2022.6', 'recorder/statistics_during_period': '2022.10',
	'calendar.get_events': '2023.12', 'weather.get_forecasts': '2023.12', 'config/floor_registry/list': '2024.3'
};
const NUMMERN_SEIT = '2022.9';
/** Das Energie-Dashboard kennt auch Leistung. Bezug, Einspeisung und Leistung am Netz standen dort zuerst in drei Listen, seit 2026.3 je Zähler in einer Zeile. */
const [LEISTUNG_SEIT, NETZ_IN_EINEM_SEIT] = ['2025.12', '2026.3'];
const aelter = (version: string, als: string) => version.localeCompare(als, 'en', { numeric: true }) < 0;
/** Was an den Geräten gerade los ist. */
const LAGEN = ['wasser', 'rauch', 'alarm', 'saugt', 'klemmt'] as const;
/** Je Port, wie man ein Spielhaus ohne Netz dazwischen erreicht (tests/gestellte_zeit.ts). `weist_ab`: Eine Leitung kommt gar nicht zustande. */
export const offene_haeuser = new Map<string, { annehmen: (ws: WebSocket) => void; weist_ab?: () => boolean; beantworten?: (q: IncomingMessage, a: ServerResponse) => void }>();
/** So steht im Logbuch, womit etwas begann: `context_domain`, `context_message`, `context_user_id` und die anderen. */
export type Grund = Record<string, string>;
type Registermeldung = { action: 'create' | 'remove' | 'update'; entity_id?: string; device_id?: string; changes?: Record<string, unknown>; old_entity_id?: string };

const BEREICHE: [id: string, name: string, etage: string | null][] = [
	['dachboden', 'Dachboden', 'dach'],
	['schlafzimmer', 'Schlafzimmer', 'og'], ['ankleide', 'Ankleide', 'og'], ['bad', 'Bad', 'og'], ['ida', 'Ida', 'og'], ['emil', 'Emil', 'og'], ['flur_oben', 'Flur oben', 'og'],
	['wohnzimmer', 'Wohnzimmer', 'eg'], ['kueche', 'Küche', 'eg'], ['flur', 'Flur', 'eg'], ['gaeste_wc', 'Gäste-WC', 'eg'], ['hwr', 'HWR', 'eg'],
	['garage', 'Garage', null], ['garten', 'Garten', null], ['keller', 'Keller', null]
];

/** Ein gemalter Garten als PNG: Himmel, Rasen, eine Hauswand mit Tür, und eine Katze, die mit jeder Sekunde ein Stück weiter ist. */
function gemalt(id: string, breite: number, hoehe: number, sekunde: number): Buffer {
	const drinnen = !id.includes('garten');
	const katze = [((sekunde * 7) % 100) / 100, 0.72];
	const farbe = (x: number, y: number): [number, number, number] => {
		if (Math.hypot((x - katze[0]) * 1.8, y - katze[1]) < 0.035) return [58, 46, 40];
		if (drinnen) return y > 0.62 ? [126 - y * 40, 112 - y * 36, 98 - y * 30] : x > 0.12 && x < 0.3 && y > 0.2 && y < 0.42 ? [176, 200, 220] : x > 0.55 && x < 0.95 && y > 0.36 ? [92, 104, 122] : [206 - y * 40, 198 - y * 40, 186 - y * 40];
		if (x > 0.68 && y > 0.18 && y < 0.62) return x > 0.8 && x < 0.9 && y > 0.32 ? [84, 96, 112] : [232 - x * 18, 222 - x * 18, 204 - x * 18];
		return y < 0.46 ? [168 + y * 90, 194 + y * 60, 222 + y * 20] : y < 0.52 ? [62, 92, 58] : [104 - y * 30, 146 - y * 40, 78 - y * 20];
	};
	const roh = Buffer.alloc((breite * 3 + 1) * hoehe);
	for (let y = 0, i = 0; y < hoehe; y++) {
		i++;
		for (let x = 0; x < breite; x++) for (const w of farbe((x + 0.5) / breite, (y + 0.5) / hoehe)) roh[i++] = w;
	}
	const stueck = (art: string, daten: Buffer) => {
		const b = Buffer.alloc(daten.length + 12);
		b.writeUInt32BE(daten.length, 0);
		b.write(art, 4, 'latin1');
		daten.copy(b, 8);
		b.writeUInt32BE(crc32(b.subarray(4, daten.length + 8)), daten.length + 8);
		return b;
	};
	const kopf = Buffer.alloc(13);
	kopf.writeUInt32BE(breite, 0);
	kopf.writeUInt32BE(hoehe, 4);
	kopf.set([8, 2, 0, 0, 0], 8);
	return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), stueck('IHDR', kopf), stueck('IDAT', deflateSync(roh)), stueck('IEND', Buffer.alloc(0))]);
}

export function spielhaus(o: { port?: number; zeit?: Tageszeit; tempo?: number; /** Dazu Antriebe, Schlösser und Kontakte, die Home Assistant nur halb kennt: ohne Klasse, ohne Rückmeldung, mit Code. */ fremd?: boolean; /** Dazu Geräte, wie sie in anderen Häusern stehen. Leer: Es ist nichts los. */ geraete?: (typeof LAGEN)[number][]; /** Die Integration lädt nicht, an der alle Kontakte und Lampen hängen. */ stumm?: boolean; /** Mit ein paar Tagen Vergangenheit, für „Was war“. */ erlebt?: boolean; /** Mit einem Mähroboter im Garten: was er gerade tut. */ maeher?: Lage; /** Mit einem Wetterdienst und seiner Vorhersage. */ wetter?: boolean; /** Mit der Integration von Pleje. */ pflege?: boolean; /** Was außer dem Zähler am Strom hängt. Ohne Angabe eine Solaranlage. */ strom?: 'speicher' | 'ohne-sonne'; /** Als welche Fassung von Home Assistant es sich ausgibt. Was es damals noch nicht gab, kennt es dann nicht. */ version?: string } = {}) {
	const zeit = o.zeit ?? 'tag';
	/** Kleiner heißt schneller, für die Tests. */
	const tempo = o.tempo ?? 1;
	const jetzt = () => Date.now() / 1000;
	const start = jetzt();
	const zustaende = new Map<string, Zustand>();
	/** Gültige Token. Die Integration legt für Hus einen eigenen an. */
	const tokens = new Set([TOKEN]);
	const eintraege: Eintrag[] = [];
	/** Die Nummer im Register (`id`). Sie bleibt, wenn jemand die Entity dort umbenennt. */
	const nummern = new Map<Eintrag, string>();
	const nummer_von = (e: Eintrag) => nummern.get(e) ?? nummern.set(e, `nr${nummern.size + 1}`).get(e)!;
	const entfernt = new Map<string, { eintrag: Eintrag; zustand: Zustand }>();
	const geraete = new Map<string, { area_id: string | null; name?: string; manufacturer?: string; model?: string; model_id?: string }>();
	const uhren = new Set<ReturnType<typeof setTimeout>>();
	/** Der Befehl, der gerade wirkt, auch noch, wenn er später ankommt. */
	let befehl: Grund | undefined;
	const spaeter = (ms: number, f: () => void) => {
		const durch = befehl;
		const u = setTimeout(() => {
			uhren.delete(u);
			befehl = durch;
			f();
			befehl = undefined;
		}, ms * tempo);
		uhren.add(u);
	};

	/** Hersteller, Modell und Artikelnummer, wie sie im Register stehen. */
	type Modell = [manufacturer: string, model: string, model_id?: string];
	type Mehr = { geraet?: string; /** Wie das Gerät im Register heißt. */ heisst?: string; modell?: Modell; platform?: string; eintrag?: string; kategorie?: string; vor_min?: number; /** Der Standardcode eines Schlosses. */ code?: string; /** Diesen Schalter zeigt Home Assistant auf Wunsch so an. */ steht_fuer?: string; /** Er selbst steht dann nicht mehr zur Wahl. */ verborgen?: boolean };
	function neu(id: string, bereich: string | null, state: string, name: string, attributes: Record<string, unknown> = {}, m: Mehr = {}) {
		zustaende.set(id, { state, attributes: { friendly_name: name, ...attributes }, seit: start - (m.vor_min ?? 90) * 60 });
		const [manufacturer, model, model_id] = m.modell ?? [];
		if (m.geraet) geraete.set(m.geraet, { area_id: bereich, ...(m.heisst ? { name: m.heisst } : {}), manufacturer, model, model_id });
		eintraege.push({ entity_id: id, area_id: m.geraet ? null : bereich, device_id: m.geraet ?? null, platform: m.platform ?? 'demo', config_entry_id: m.eintrag ?? null, entity_category: m.kategorie ?? null, hidden_by: m.verborgen ? 'integration' : null, disabled_by: null, options: { ...(m.code ? { lock: { default_code: m.code } } : {}), ...(m.steht_fuer ? { switch_as_x: { entity_id: m.steht_fuer, invert: false } } : {}) } });
	}

	const abend = zeit === 'abend';
	const weg = zeit === 'weg';
	/** Was eine Lampe mit Weißton oder Farbe außerdem nennt. Aus sagt sie nur, was sie könnte, wie in Home Assistant. */
	const ton = (kann: 'weiss' | 'bunt' | undefined, an: boolean) => (kann ? { supported_color_modes: kann === 'bunt' ? ['color_temp', 'xy'] : ['color_temp'], min_color_temp_kelvin: 2000, max_color_temp_kelvin: 6500, ...(an ? { color_mode: 'color_temp', color_temp_kelvin: 2700, hs_color: [28.3, 65.3] } : { color_mode: null, color_temp_kelvin: null, hs_color: null }) } : {});
	const lampe = (id: string, bereich: string, name: string, hell: number | null, dimmbar = true, modell?: Modell, kann?: 'weiss' | 'bunt') =>
		neu(`light.${id}`, bereich, !weg && hell ? 'on' : 'off', name, { supported_color_modes: [dimmbar ? 'brightness' : 'onoff'], ...ton(kann, !weg && !!hell), ...(dimmbar && hell && !weg ? { brightness: Math.round((hell * 255) / 100) } : {}) }, modell ? { geraet: `d_${id}`, modell } : {});
	/* Beim Nachttisch steht die Leuchtkraft im Modell, Esstisch und Stehlampe kennt Hus an der Artikelnummer. Die am Sofa steht für verschieden helle Lampen. */
	lampe('esstisch', 'wohnzimmer', 'Wohnzimmer Esstisch', abend ? 35 : 80, true, ['Philips', 'Hue white A60 bulb E27 bluetooth', '8718699673147']);
	lampe('stehlampe', 'wohnzimmer', 'Wohnzimmer Stehlampe', abend ? 40 : 60, true, ['Signify Netherlands B.V.', 'Hue color lamp', 'LCA004'], 'bunt');
	lampe('sofa', 'wohnzimmer', 'Wohnzimmer Sofa', abend ? 25 : 100, true, ['Philips', 'Hue white and color ambiance E26/E27/E14', '9290012573A'], 'bunt');
	lampe('regal', 'wohnzimmer', 'Wohnzimmer Regal', 30);
	lampe('tv_licht', 'wohnzimmer', 'Wohnzimmer TV', abend ? 55 : null);
	lampe('fensterstern', 'wohnzimmer', 'Wohnzimmer Stern', 100, false);
	lampe('kueche_decke', 'kueche', 'Küche Decke', abend ? null : 90);
	lampe('kueche_zeile', 'kueche', 'Küche Küchenzeile', abend ? null : 100);
	lampe('kueche_pendel', 'kueche', 'Küche Pendelleuchte', null);
	lampe('flur', 'flur', 'Flur Decke', 45);
	lampe('garderobe', 'flur', 'Flur Garderobe', abend ? null : 50);
	lampe('gaeste_wc', 'gaeste_wc', 'Gäste-WC Decke', null);
	lampe('hwr', 'hwr', 'HWR Decke', null, false);
	lampe('schlafzimmer', 'schlafzimmer', 'Schlafzimmer Decke', null);
	lampe('nachttisch', 'schlafzimmer', 'Schlafzimmer Nachttisch', abend ? 20 : null, true, ['IKEA', 'TRADFRI bulb E14, white spectrum, globe, opal, 400 lm', 'LED1536G5'], 'weiss');
	lampe('ankleide', 'ankleide', 'Ankleide Schrank', null, false);
	lampe('bad', 'bad', 'Bad Decke', null);
	lampe('bad_spiegel', 'bad', 'Bad Spiegel', null, false);
	lampe('ida', 'ida', 'Ida Decke', null);
	lampe('ida_nachtlicht', 'ida', 'Ida Nachtlicht', abend ? 10 : null);
	lampe('emil', 'emil', 'Emil Decke', null);
	lampe('flur_oben', 'flur_oben', 'Flur oben Decke', abend ? null : 20);
	lampe('dachboden', 'dachboden', 'Dachboden Decke', null, false);
	/* Die eine, die nie antwortet. */
	lampe('garage_decke', 'garage', 'Garage Decke', abend ? 100 : null, false);
	lampe('garage_werkbank', 'garage', 'Garage Werkbank', null, false);
	lampe('hauswand', 'garten', 'Garten Hauswand', abend ? 70 : null);
	lampe('terrasse', 'garten', 'Garten Terrasse', abend ? 60 : null);
	neu('light.wohnzimmer_alle', 'wohnzimmer', 'on', 'Wohnzimmer Alle', { supported_color_modes: ['brightness'], entity_id: ['light.esstisch', 'light.stehlampe', 'light.sofa'] });

	const rollladen = (n: number, pos: number) => neu(`cover.rollladen_${n}`, 'wohnzimmer', pos ? 'open' : 'closed', `Wohnzimmer Rollladen ${n}`, { device_class: 'shutter', current_position: pos });
	const griff = (id: string, bereich: string, name: string, state = 'closed', vor_min = 400) => {
		neu(`sensor.${id}`, bereich, state, name, { device_class: 'enum', options: ['closed', 'tilted', 'open'] }, { geraet: `d_${id}`, vor_min });
		neu(`binary_sensor.${id}`, bereich, state === 'closed' ? 'off' : 'on', name, { device_class: 'window' }, { geraet: `d_${id}`, vor_min });
	};
	for (const n of [1, 2, 3, 4]) {
		rollladen(n, abend ? 0 : n === 2 ? 100 : 30);
		griff(`terrassentuer_${n}`, 'wohnzimmer', `Wohnzimmer Terrassentür ${n}`, !abend && !weg && n === 2 ? 'open' : 'closed', 12);
	}
	griff('fenster_schlafzimmer', 'schlafzimmer', 'Schlafzimmer Fenster');
	griff('fenster_ida', 'ida', 'Ida Fenster', abend ? 'tilted' : 'closed', 320);
	griff('fenster_emil', 'emil', 'Emil Fenster');
	griff('fenster_kueche', 'kueche', 'Küche Fenster');
	const kontakt = (id: string, bereich: string, name: string, klasse: string, state = 'off', vor_min = 230) => neu(`binary_sensor.${id}`, bereich, state, name, { device_class: klasse }, { vor_min });
	kontakt('haustuer', 'flur', 'Haustür', 'door');
	kontakt('garagentuer', 'garage', 'Garagentür', 'door');
	kontakt('garage_fenster', 'garage', 'Garage Fenster', 'window');
	kontakt('badtuer', 'bad', 'Badtür', 'door', 'on', 30);
	neu('cover.garagentor', 'garage', zeit === 'tag' ? 'open' : 'closed', 'Garagentor', { device_class: 'garage', current_position: zeit === 'tag' ? 100 : 0 }, { vor_min: 265 });
	neu('lock.garagentuer', 'garage', weg ? 'locked' : 'unlocked', 'Garagentür', {}, { vor_min: 200 });

	const thermostat = (id: string, bereich: string, name: string, ist: number, soll: number, heizt = false) =>
		neu(`climate.${id}`, bereich, 'heat', name, { current_temperature: ist, temperature: soll, min_temp: 5, max_temp: 30, target_temp_step: 0.5, hvac_action: heizt ? 'heating' : 'idle' });
	thermostat('bad', 'bad', 'Bad Heizkörper', 21.4, 23, true);
	thermostat('gaeste_wc', 'gaeste_wc', 'Gäste-WC Heizkörper', 21.9, 22);
	const fuehler = (id: string, bereich: string, t: number, f: number) => {
		neu(`sensor.${id}_temperatur`, bereich, String(t), `${id} Temperatur`, { device_class: 'temperature', unit_of_measurement: '°C' });
		neu(`sensor.${id}_feuchte`, bereich, String(f), `${id} Feuchte`, { device_class: 'humidity', unit_of_measurement: '%' });
	};
	fuehler('wohnzimmer', 'wohnzimmer', 22.3, 41);
	fuehler('kueche', 'kueche', 21.8, 45);
	fuehler('bad', 'bad', 21.4, 58);
	fuehler('schlafzimmer', 'schlafzimmer', 18.2, 49);
	fuehler('garten', 'garten', abend ? 1.8 : 4.6, 88);

	neu('person.anna', null, weg ? 'Büro' : 'home', 'Anna', {}, { vor_min: weg ? 180 : 260 });
	neu('person.ben', null, weg ? 'not_home' : 'home', 'Ben', {}, { vor_min: weg ? 45 : 240 });
	/** Eigene Szenen von Home Assistant nennen, was sie stellen. Fremde tun das nicht. */
	const szene = (id: string, name: string, raum?: string, bereich: string | null = null) =>
		neu(`scene.${id}`, bereich, '2026-12-20T18:00:00+00:00', name, { entity_id: [...zustaende.keys()].filter((x) => x.startsWith('light.') && (!raum || eintraege.find((e) => e.entity_id === x)?.area_id === raum || geraete.get(eintraege.find((e) => e.entity_id === x)?.device_id ?? '')?.area_id === raum)) }, { platform: 'homeassistant' });
	szene('hell', 'Hell', 'wohnzimmer');
	szene('gemuetlich', 'Gemütlich', 'wohnzimmer');
	szene('kochen', 'Kochen', 'wohnzimmer', 'kueche');
	szene('garten_an', 'Garten an', 'garten');
	szene('kino', 'Kino', 'wohnzimmer');
	szene('alles_aus', 'Alles aus');
	neu('script.gute_nacht', null, 'off', 'Gute Nacht', { last_triggered: new Date((start - 90_000) * 1000).toISOString() });
	neu('input_boolean.gaeste', null, 'off', 'Gäste-Modus');
	neu('input_boolean.kameras', null, weg ? 'on' : 'off', 'Kameras', {}, { vor_min: weg ? 45 : 240 });
	neu('camera.garten', 'garten', weg ? 'recording' : 'idle', 'Garten Kamera', { supported_features: 2 });
	neu('camera.garage', 'garage', weg ? 'recording' : 'idle', 'Garage Kamera', { supported_features: 0 });
	neu('switch.kaffeemaschine', 'kueche', 'off', 'Kaffeemaschine', {}, { geraet: 'd_kaffee' });
	neu('switch.stoerer', 'hwr', 'on', 'Bediensperre', {}, { kategorie: 'config' });
	neu('binary_sensor.waschmaschine', 'hwr', zeit === 'tag' ? 'on' : 'off', 'Waschmaschine', { device_class: 'running' }, { vor_min: 48 });
	neu('calendar.muell', null, 'off', 'Müllabfuhr');
	neu('sensor.kombi_tank', null, '62', 'Kombi Tank', { unit_of_measurement: '%' });
	neu('sensor.kombi_reichweite', null, '540', 'Kombi Reichweite', { unit_of_measurement: 'km' });
	neu('sensor.tankstelle_super_e10', null, '1.739', 'Tankstelle Super E10', { unit_of_measurement: '€', state_class: 'measurement' });
	if (o.wetter) neu('weather.forecast_home', null, abend ? 'cloudy' : 'partlycloudy', 'Zuhause', { temperature: 7.4, temperature_unit: '°C', supported_features: 3 }, { platform: 'met' });
	/** Name → Kennung. Die nennt Home Assistant nur, wenn man in den Medien blättert. */
	const apps: Spielhaus['apps'] = { 'ARD Mediathek': 'de.swr.avp.ard.tablet', Computer: 'com.apple.TVHomeSharing', 'Disney+': 'com.disney.disneyplus', Einstellungen: 'com.apple.TVSettings', Fotos: 'com.apple.TVPhotos', Musik: 'com.apple.TVMusic', Netflix: 'com.netflix.Netflix', Podcasts: 'com.apple.podcasts', TV: 'com.apple.TVWatchList', YouTube: 'com.google.ios.youtube', ZDF: 'de.zdf.mediathek.universal' };
	neu('media_player.apple_tv', 'wohnzimmer', abend ? 'playing' : 'off', 'Wohnzimmer Apple TV', { supported_features: 450_487, source_list: Object.keys(apps), ...(abend ? { app_name: 'Netflix', media_title: 'Der Tatortreiniger' } : {}) }, { geraet: 'd_atv', platform: 'apple_tv', eintrag: 'e_atv' });
	neu('remote.apple_tv', 'wohnzimmer', 'on', 'Wohnzimmer Apple TV', {}, { geraet: 'd_atv', platform: 'apple_tv', eintrag: 'e_atv' });
	neu('binary_sensor.apple_tv_tastatur', 'wohnzimmer', 'off', 'Apple TV Tastaturfokus', {}, { geraet: 'd_atv', platform: 'apple_tv', eintrag: 'e_atv' });
	/* Abends spielt die Küche direkt, das Bad über Music Assistant. */
	const lieder = ['Der erste Kaffee', 'Morgens am Fjord', 'Heimweg'];
	const pod = { supported_features: 448_439, volume_level: 0.15 };
	neu('media_player.kueche', 'kueche', abend ? 'playing' : 'idle', 'Küche', { ...pod, ...(abend && { media_title: lieder[0], media_artist: 'Sund & Meer' }) }, { geraet: 'd_pod', modell: ['Apple', 'HomePod Mini'], platform: 'apple_tv' });
	neu('media_player.bad', 'bad', 'idle', 'Bad', pod, { geraet: 'd_bad', modell: ['Apple', 'HomePod'], platform: 'apple_tv' });
	neu('media_player.radio_bad', 'bad', abend ? 'playing' : 'idle', 'Radio Bad', { ...pod, ...(abend && { media_title: 'Küstenradio' }) }, { geraet: 'd_radio', modell: ['Apple', 'HomePod'], platform: 'music_assistant' });

	/* Was in fremden Häusern vorkommt. Hus erkennt es am Namen, am Raum und an der Integration (lib/server/ha/erkennen.ts). */
	if (o.fremd) {
		const FUNK = { assumed_state: true, supported_features: 11 };
		neu('cover.kanal_1', 'garage', 'closed', 'Garagentor links', { current_position: 0 });
		neu('cover.kanal_2', 'garage', 'closed', 'Kanal 2', { current_position: 0, device_class: 'shutter' }, { platform: 'shelly' });
		neu('cover.dachfenster', 'dachboden', 'closed', 'Dachfenster', { current_position: 0, device_class: 'window' }, { platform: 'velux' });
		neu('cover.laden', 'dachboden', 'closed', 'Rollladen Dachboden', { current_position: 0, device_class: 'shutter' });
		neu('cover.markise', 'garten', 'closed', 'Markise', { current_position: 0, device_class: 'awning' }, { platform: 'overkiz' });
		neu('cover.funk', 'kueche', 'unknown', 'Rollladen Küche', { ...FUNK, device_class: 'shutter' }, { platform: 'overkiz' });
		neu('cover.kueche', 'kueche', 'open', 'Rollladen Küche 2', { device_class: 'shutter', current_position: 100, supported_features: 15 });
		/* Am Raffstore fährt der Behang, und die Lamellen drehen für sich. An der Jalousie im Bad drehen nur sie, sind in der Mitte offen und an beiden Enden zu. Die am Funk sagt nichts. */
		for (const [seite, neigung] of [['links', 100], ['rechts', 40]] as const) neu(`cover.raffstore_${seite}`, 'schlafzimmer', 'closed', `Schlafzimmer Raffstore ${seite}`, { device_class: 'blind', supported_features: 255, current_position: 0, current_tilt_position: neigung, open_tilt_position: 100, closed_tilt_positions: [0] }, { platform: seite === 'links' ? 'homematicip_cloud' : 'shelly' });
		neu('cover.jalousie', 'bad', 'open', 'Bad Jalousie', { device_class: 'blind', supported_features: 240, current_tilt_position: 50, open_tilt_position: 50, closed_tilt_positions: [0, 100] }, { platform: 'switchbot' });
		neu('cover.jalousie_funk', 'flur_oben', 'unknown', 'Flur oben Jalousie', { ...FUNK, device_class: 'blind', supported_features: 123 }, { platform: 'overkiz' });
		neu('cover.hoftor', 'garten', 'closed', 'Hoftor', { ...FUNK, device_class: 'gate', supported_features: 3 }, { platform: 'overkiz' });
		neu('cover.einfahrt', 'garten', 'closed', 'Einfahrtstor', { ...FUNK, device_class: 'gate' }, { platform: 'rflink' });
		neu('lock.pin', 'keller', 'locked', 'Kellertür', { code_format: '^\\d{4}$' });
		neu('lock.gemerkt', 'flur', 'locked', 'Hintertür', { code_format: '^\\d{4}$' }, { platform: 'zwave_js', code: '1234' });
		neu('lock.nuki', 'flur', 'unlocked', 'Wohnungstür', { supported_features: 1 }, { platform: 'nuki', geraet: 'd_nuki' });
		neu('binary_sensor.nuki', 'flur', 'on', 'Wohnungstür Türsensor', { device_class: 'door' }, { platform: 'nuki', geraet: 'd_nuki' });
		neu('lock.auto', null, 'unlocked', 'Kombi Türen', {}, { platform: 'teslemetry' });
		neu('scene.garage_auf', null, '2026-12-20T18:00:00+00:00', 'Garage auf', {}, { platform: 'tuya' });
		neu('switch.oeffner', 'flur', 'off', 'Türöffner', {}, { platform: 'shelly' });
		/* Am selben Relais hängt auch das Treppenlicht, daher die Kennung. Und die Szene sagt nicht, dass sie damit aufschließt. */
		neu('switch.treppenlicht_2', 'flur', 'off', 'Haustür öffnen', {}, { platform: 'shelly' });
		neu('scene.heimkommen', 'flur', '2026-12-20T18:00:00+00:00', 'Heimkommen', { entity_id: ['light.flur', 'switch.treppenlicht_2'] }, { platform: 'homeassistant' });
		/* Ein Relais, das jemand als Schloss anzeigen lässt, und eins als Licht, auch wenn es wie ein Türöffner heißt. */
		neu('switch.relais_3', 'keller', 'on', 'Relais 3', {}, { platform: 'shelly' });
		neu('lock.relais_3', 'keller', 'locked', 'Heizungskeller', {}, { platform: 'switch_as_x', steht_fuer: 'switch.relais_3' });
		neu('switch.torlampe', 'garten', 'off', 'Garagentoröffner', {}, { platform: 'shelly' });
		neu('light.torlampe', 'garten', 'off', 'Garten Torlampe', { supported_color_modes: ['onoff'] }, { platform: 'switch_as_x', steht_fuer: 'switch.torlampe' });
		neu('cover.shelly_3', 'garten', 'closed', 'Garagentür', { current_position: 0, device_class: 'shutter' }, { platform: 'shelly' });
		/* Zwei Riegel an einer Tür. Vom oberen weiß Home Assistant es nicht, sagt das an der Gruppe aber nicht. */
		neu('lock.seite_oben', 'keller', 'locked', 'Seitentür oben', { assumed_state: true });
		neu('lock.seite_unten', 'keller', 'locked', 'Seitentür unten');
		neu('lock.seite', 'keller', 'locked', 'Seitentür', { entity_id: ['lock.seite_oben', 'lock.seite_unten'] }, { platform: 'group' });
		neu('binary_sensor.knx_4', 'keller', 'on', 'Kellerfenster', {}, { platform: 'knx' });
		neu('sensor.griff', 'keller', 'tilt', 'Fenstergriff Keller', {}, { platform: 'enocean' });
	}

	/* Was in anderen Häusern steht und in diesem nicht. */
	if (o.geraete) {
		const los = (l: (typeof LAGEN)[number]) => o.geraete!.includes(l);
		const KLIMA = { hvac_modes: ['off', 'heat', 'cool', 'heat_cool', 'dry', 'fan_only'], min_temp: 16, max_temp: 30, target_temp_step: 1, supported_features: 393 };
		neu('climate.klima_wohnzimmer', 'wohnzimmer', 'cool', 'Wohnzimmer Klimaanlage', { ...KLIMA, current_temperature: 25.6, temperature: 23, hvac_action: 'cooling' }, { platform: 'daikin' });
		neu('climate.klima_schlafzimmer', 'schlafzimmer', 'off', 'Schlafzimmer Klimaanlage', { ...KLIMA, current_temperature: 26.8, temperature: 22, hvac_action: 'off' }, { platform: 'daikin' });
		const HEIZKOERPER = { hvac_modes: ['heat', 'off'], min_temp: 5, max_temp: 30, target_temp_step: 0.5, supported_features: 385 };
		neu('climate.schlafzimmer', 'schlafzimmer', 'heat', 'Schlafzimmer Heizkörper', { ...HEIZKOERPER, current_temperature: 18.2, temperature: 18, hvac_action: 'idle' }, { platform: 'tado' });
		neu('climate.kueche', 'kueche', 'heat', 'Küche Heizkörper', { ...HEIZKOERPER, current_temperature: 21.8, temperature: 21, hvac_action: 'heating' }, { platform: 'tado' });
		neu('climate.emil', 'emil', 'off', 'Emil Heizkörper', { ...HEIZKOERPER, current_temperature: 17.4, temperature: 21, hvac_action: 'off' }, { platform: 'tado' });
		neu('vacuum.robi', 'flur', los('saugt') ? 'cleaning' : los('klemmt') ? 'error' : 'docked', 'Robi', { supported_features: 13_852 }, { platform: 'roborock', geraet: 'd_robi', vor_min: 24 });
		// Den LG kann Home Assistant ohne eigene Automation nur ausschalten. Den Samsung führt es zweimal.
		neu('media_player.lg', 'schlafzimmer', 'on', 'Schlafzimmer LG TV', { device_class: 'tv', source: 'Das Erste', source_list: ['Das Erste', 'HDMI 1', 'Netflix'], supported_features: 2432 - 128 }, { platform: 'webostv', geraet: 'd_lg' });
		neu('media_player.samsung', 'dachboden', 'off', 'Dachboden Samsung', { device_class: 'tv', supported_features: 2432 - 128 }, { platform: 'samsungtv', geraet: 'd_samsung' });
		neu('media_player.samsung_2', 'dachboden', 'off', 'Dachboden Samsung Frame', { device_class: 'tv', supported_features: 2432 }, { platform: 'smartthings', geraet: 'd_samsung' });
		neu('binary_sensor.kuehlschrank', 'kueche', 'on', 'Kühlschrank Tür', { device_class: 'door' }, { platform: 'smartthings', geraet: 'd_kuehl', modell: ['Samsung Electronics', 'TP2X_REF_20K'], vor_min: 1 });
		neu('binary_sensor.briefkasten', 'garten', 'on', 'Briefkasten', { device_class: 'door' }, { platform: 'zha' });
		const melder = (id: string, bereich: string, name: string, klasse: string, an = false) => neu(`binary_sensor.${id}`, bereich, an ? 'on' : 'off', name, { device_class: klasse }, { platform: 'zha', vor_min: an ? 8 : 9000 });
		melder('wasser_keller', 'keller', 'Wassermelder', 'moisture', los('wasser'));
		melder('wasser_bad', 'bad', 'Bad Wassermelder', 'moisture');
		melder('rauch_flur', 'flur', 'Rauchmelder Flur', 'smoke');
		melder('rauch_kueche', 'kueche', 'Rauchmelder Küche', 'smoke', los('rauch'));
		melder('co_hwr', 'hwr', 'CO-Melder', 'carbon_monoxide');
		neu('alarm_control_panel.haus', 'flur', los('alarm') ? 'pending' : 'armed_home', 'Alarmanlage', { code_format: 'number', supported_features: 3 }, { platform: 'manual', vor_min: 1 });
		neu('fan.schlafzimmer', 'schlafzimmer', 'off', 'Schlafzimmer Deckenventilator', { supported_features: 49 });
		neu('humidifier.ida', 'ida', 'on', 'Ida Luftbefeuchter', { humidity: 45, supported_features: 0 });
		neu('switch.stecker', 'wohnzimmer', 'on', 'Wohnzimmer Leselampe', {}, { platform: 'tplink' });
		// Die Lampe daneben ließ jemand in Home Assistant als Licht anzeigen. Wo sie steht, weiß nur ihr Schalter.
		neu('switch.flurlampe', 'flur', 'off', 'Flur Stehlampe', {}, { platform: 'tplink', verborgen: true });
		neu('light.flurlampe', null, 'off', 'Flur Stehlampe', { supported_color_modes: ['onoff'] }, { platform: 'switch_as_x', steht_fuer: 'switch.flurlampe' });
		// Sagt selbst, was er tut, und lässt sich unter „Maschine hinzufügen“ eintragen.
		neu('sensor.trockner_zustand', 'hwr', 'stop', 'Trockner Maschinenzustand', { device_class: 'enum', options: ['pause', 'run', 'stop'] }, { platform: 'smartthings', geraet: 'd_trockner', heisst: 'Trockner', modell: ['Samsung Electronics', 'DA_WM_TP2_20_COMMON'] });
		neu('media_player.sonos', 'kueche', 'playing', 'Sonos Küche', { device_class: 'speaker', media_title: 'Nachrichten' }, { platform: 'sonos', geraet: 'd_sonos', heisst: 'Sonos Küche', modell: ['Sonos', 'One SL'] });
		neu('binary_sensor.flur_bewegung', 'flur', 'off', 'Flur Bewegung', { device_class: 'motion' }, { platform: 'zha', geraet: 'd_bewegung', heisst: 'Bewegungsmelder Flur' });
		neu('sensor.keller_temperatur', 'keller', '14.6', 'Keller Temperatur', { device_class: 'temperature', unit_of_measurement: '°C' }, { platform: 'zha', geraet: 'd_thermo', heisst: 'Thermometer Keller' });
		// Nur die Gruppe hat einen Raum, die Leuchtmittel darin nicht.
		for (const n of [1, 2, 3]) neu(`light.spot_${n}`, null, abend ? 'on' : 'off', `Spot ${n}`, { supported_color_modes: ['brightness'], ...(abend ? { brightness: 180 } : {}) }, { platform: 'hue' });
		neu('light.spots', 'keller', abend ? 'on' : 'off', 'Keller Spots', { supported_color_modes: ['brightness'], entity_id: ['light.spot_1', 'light.spot_2', 'light.spot_3'], ...(abend ? { brightness: 180 } : {}) }, { platform: 'group' });
	}
	const verstummt = (id: string, z: Zustand) => id.startsWith('light.') || id.startsWith('cover.garage') || ['door', 'window'].includes(String(z.attributes.device_class)) || (id.startsWith('sensor.') && z.attributes.device_class === 'enum');
	if (o.stumm) for (const [id, z] of zustaende) if (verstummt(id, z)) zustaende.set(id, { ...z, state: 'unavailable' });

	let rasmus: Spielmaeher | undefined;
	if (o.maeher) {
		neu(RASMUS, 'garten', { maeht: 'mowing', steckt: 'error', station: 'docked', aus: 'unavailable' }[o.maeher], 'Rasmus', { supported_features: 7 }, { geraet: 'd_maeher', platform: 'dreame_mower', vor_min: 17 });
		rasmus = spielmaeher({ lage: o.maeher, tempo, zustand: (state) => zustaende.get(RASMUS)!.state !== state && setzen(RASMUS, state) });
	}

	const pleje = o.pflege ? spielpleje() : undefined;
	if (pleje) neu('sensor.pleje_faellige_aufgaben', null, '2', 'Pleje Fällige Aufgaben', {}, { platform: 'pleje', geraet: 'd_pleje' });

	/* ---------- Strom ---------- */
	const VERBRAUCHER: [id: string, name: string, schalter?: string][] = [['waermepumpe', 'Wärmepumpe'], ['spuelmaschine', 'Spülmaschine'], ['waschmaschine', 'Waschmaschine'], ['backofen', 'Backofen'], ['kaffee', 'Kaffeemaschine', 'd_kaffee']];
	for (const [id, name, geraet] of VERBRAUCHER) neu(`sensor.${id}_leistung`, null, '0', `${name} Leistung`, { device_class: 'power', unit_of_measurement: 'W' }, { geraet: geraet ?? `d_${id}`, kategorie: 'diagnostic' });
	neu('sensor.netz_leistung', null, '0', 'Netz', { device_class: 'power', unit_of_measurement: 'W' });
	neu('sensor.pv_leistung', null, '0', 'Photovoltaik', { device_class: 'power', unit_of_measurement: 'W' });
	if (o.strom === 'speicher') neu('sensor.speicher_leistung', null, '0', 'Speicher', { device_class: 'power', unit_of_measurement: 'kW' });

	/** Zufall, der bei gleicher Zeit gleich ausfällt. */
	const wuerfel = (n: number) => {
		const x = Math.sin(n * 12.9898) * 43_758.5453;
		return x - Math.floor(x);
	};
	/** Stunde des Tages in Berlin, mit Bruchteil. */
	const stunde = (t: number) => ((t / 3600 + 1) % 24) + 0;
	const zwischen = (h: number, von: number, bis: number) => h >= von && h < bis;
	function watt(id: string, t: number): number {
		const h = stunde(t);
		const r = wuerfel(Math.floor(t / 20));
		switch (id) {
			case 'waermepumpe':
				return (Math.floor(t / 2400) % 3 === 0 ? 1450 : 430) + r * 60;
			case 'spuelmaschine':
				return zwischen(h, 1.1, 1.4) || zwischen(h, 2.2, 2.6) ? 2050 + r * 60 : zwischen(h, 1.1, 2.6) ? 60 : 0;
			case 'waschmaschine':
				return zwischen(h, 8.7, 9.0) ? 2010 + r * 80 : zwischen(h, 8.7, 10.4) ? 90 + r * 260 : 0;
			case 'backofen':
				return zwischen(h, 7.1, 7.35) || (zwischen(h, 7.35, 7.8) && Math.floor(t / 90) % 3 === 0) ? 3300 : 0;
			case 'kaffee':
				return zwischen(h, 6.5, 9.5) && Math.floor(t / 60) % 23 === 0 ? 1350 : 0;
			case 'pv':
				return Math.max(0, Math.sin(((h - 8.3) / 7.7) * Math.PI)) * (zwischen(h, 8.3, 16) ? 1 : 0) * (2600 - wuerfel(Math.floor(t / 300)) * 1500);
			default:
				return 0;
		}
	}
	const sonne = (t: number) => (o.strom === 'ohne-sonne' ? 0 : watt('pv', t));
	const last = (t: number) => 260 + wuerfel(Math.floor(t / 10)) * 240 + VERBRAUCHER.reduce((s, [id]) => s + watt(id, t), 0);
	/** Positiv: Er gibt ab. Mittags nimmt er, was übrig ist, bis er voll ist, abends gibt er es zurück. */
	function speicher(t: number): number {
		if (o.strom !== 'speicher') return 0;
		const h = stunde(t);
		return zwischen(h, 8, 14) ? -Math.min(1800, Math.max(0, sonne(t) - last(t))) : zwischen(h, 17, 24) || zwischen(h, 0, 3) ? Math.min(1200, last(t)) : 0;
	}
	const netz = (t: number) => last(t) - sonne(t) - speicher(t);
	const messwert = (entity: string, t: number) => (entity === 'sensor.speicher_leistung' ? Math.round(speicher(t)) / 1000 : Math.round(entity === 'sensor.netz_leistung' ? netz(t) : entity === 'sensor.pv_leistung' ? watt('pv', t) : watt(entity.slice(7, -9), t)));

	/* ---------- Was war ---------- */
	/** Je Entity ihre Zustände, die ältesten zuerst, und was das Logbuch dazu sagt. Nur, wo jemand etwas eingetragen hat: Alles andere ist im Verlauf so, wie es jetzt ist. */
	const erlebtes = new Map<string, { s: string; lu: number; grund?: Grund }[]>();
	const erlebt = (id: string, l: [vor_s: number, state: string, grund?: Grund][]) => void erlebtes.set(id, l.map(([vor, s, grund]) => ({ s, lu: jetzt() - vor, grund })));
	const HOMEKIT = (befehl: string): Grund => ({ context_event_type: 'homekit_state_change', context_domain: 'homekit', context_name: 'HomeKit', context_message: `send command ${befehl} for Annas Gerät` });
	const AUTOMATION = (quelle: string): Grund => ({ context_event_type: 'automation_triggered', context_domain: 'automation', context_name: 'Anna kommt heim', context_message: `triggered by ${quelle}`, context_source: quelle, context_entity_id: 'automation.anna_kommt_heim' });
	// Sie sagt selbst, dass sie läuft. Seit wann, liest Hus im Verlauf nach.
	if (zeit === 'tag') erlebt('binary_sensor.waschmaschine', [[2 * 86_400, 'off'], [48 * 60, 'on']]);
	if (o.erlebt && zeit === 'tag') {
		neu('event.flur_taster', 'flur', '2026-12-20T18:00:00+00:00', 'Flur Taster', { device_class: 'button' });
		neu('binary_sensor.bad_bewegung', 'bad', 'off', 'Bad Bewegung', { device_class: 'motion' });
		const [h, tag] = [3600, 86_400];
		erlebt('cover.garagentor', [[3 * tag, 'closed'], [tag + 5 * h, 'opening', AUTOMATION('state of event.flur_taster')], [tag + 5 * h - 14, 'open'], [tag + 2 * h, 'closing', HOMEKIT('close_cover')], [tag + 2 * h - 15, 'closed'], [265 * 60, 'opening', HOMEKIT('open_cover')], [265 * 60 - 15, 'open'], [h, 'closing'], [h - 5, 'open', HOMEKIT('close_cover')]]);
		erlebt('light.flur', [[2 * tag, 'on'], [tag, 'off', AUTOMATION('time')], [6 * h, 'on', AUTOMATION('state of event.flur_taster')], [5 * h, 'unavailable'], [5 * h - 90, 'off'], [90 * 60, 'on', AUTOMATION('numeric state of zone.home')]]);
		erlebt('light.bad', [[tag, 'off'], [4 * h, 'on', AUTOMATION('state of binary_sensor.bad_bewegung')], [4 * h - 40, 'off', AUTOMATION('state of binary_sensor.bad_bewegung')], [2 * h, 'on'], [90 * 60, 'off', { context_event_type: 'call_service', context_domain: 'light', context_service: 'turn_off', context_user_id: 'u-ben' }]]);
		erlebt('lock.garagentuer', [[2 * tag, 'unlocked'], [10 * h, 'locking', AUTOMATION('sun event sunset')], [10 * h - 2, 'locked'], [200 * 60, 'unlocking', AUTOMATION('state of person.anna')], [200 * 60 - 2, 'unlocked']]);
		erlebt('binary_sensor.garagentuer', [[2 * tag, 'off'], [230 * 60 + 40, 'on'], [230 * 60, 'off']]);
	}
	/** Seit es etwas zu erzählen gibt, kommt dazu, was gerade geschieht. */
	function merken(id: string, state: string, grund?: Grund) {
		const l = erlebtes.get(id);
		if (l && l.at(-1)?.s !== state) l.push({ s: state, lu: jetzt(), grund });
	}

	/* ---------- Ereignisse ---------- */
	const zuhoerer = new Set<{ ws: WebSocket; id: number; ids: Set<string> }>();
	const register_hoerer = new Set<{ ws: WebSocket; id: number; typ: string }>();
	const aufrufe: { domain: string; service: string; daten: Record<string, unknown>; ziel: string[] }[] = [];

	function setzen(id: string, state: string, attributes: Record<string, unknown> = {}, seit?: number) {
		const alt = zustaende.get(id);
		if (!alt) throw new Error(`Spielhaus kennt ${id} nicht.`);
		merken(id, state, befehl);
		const neuer = { state, attributes: { ...alt.attributes, ...attributes }, seit: seit ?? (state === alt.state ? alt.seit : jetzt()) };
		const weggefallen = Object.entries(attributes).filter(([, w]) => w === undefined).map(([k]) => k);
		for (const k of weggefallen) delete neuer.attributes[k];
		zustaende.set(id, neuer);
		for (const z of zuhoerer) {
			if (!z.ids.has(id)) continue;
			const c = { '+': { ...(state !== alt.state || seit !== undefined ? { s: state, lc: neuer.seit } : { lu: jetzt() }), a: Object.fromEntries(Object.entries(attributes).filter(([, w]) => w !== undefined)) }, ...(weggefallen.length ? { '-': { a: weggefallen } } : {}) };
			z.ws.send(JSON.stringify({ id: z.id, type: 'event', event: { c: { [id]: c } } }));
		}
	}

	/** Eine Entity ist weg, etwa weil jemand sie gelöscht oder umbenannt hat. */
	function verschwinden(id: string) {
		zustaende.delete(id);
		for (const z of zuhoerer) if (z.ids.has(id)) z.ws.send(JSON.stringify({ id: z.id, type: 'event', event: { r: [id] } }));
	}
	/** Wie dort: Bei `update` steht unter `changes`, was jetzt anders ist, mit dem alten Wert. */
	function register_melden(was: 'area' | 'floor' | 'device' | 'entity', data: Registermeldung) {
		const typ = `${was}_registry_updated`;
		for (const z of register_hoerer) if (z.typ === typ) z.ws.send(JSON.stringify({ id: z.id, type: 'event', event: { event_type: typ, data } }));
	}

	/** Ein Rollladen fährt in Schritten, und wer dazwischenruft, hält ihn an. */
	const fahrten = new Map<string, number>();
	let fahrt = 0;
	function fahren(id: string, ziel: number) {
		const nr = ++fahrt;
		fahrten.set(id, nr);
		const z = zustaende.get(id)!;
		// Ein Funkmotor meldet sich nicht zurück: Entweder glaubt Home Assistant sofort, was es schickte, oder es weiß nie etwas.
		if (z.attributes.assumed_state) return z.state === 'unknown' ? undefined : setzen(id, ziel ? 'open' : 'closed');
		if (z.attributes.current_position === undefined) {
			// Manches Relais ohne Kalibrierung sagt, dass es fährt, und danach nicht, wie es steht.
			const nie = z.state === 'unknown';
			setzen(id, ziel ? 'opening' : 'closing');
			return spaeter(1500, () => fahrten.get(id) === nr && setzen(id, nie ? 'unknown' : ziel ? 'open' : 'closed'));
		}
		const pos = () => Number(zustaende.get(id)!.attributes.current_position);
		setzen(id, ziel > pos() ? 'opening' : 'closing');
		const schritt = () => {
			if (fahrten.get(id) !== nr) return;
			const p = pos();
			const n = Math.abs(ziel - p) <= 10 ? ziel : p + Math.sign(ziel - p) * 10;
			// Ganz unten schließen die Lamellen, ganz oben hängen sie offen im Kasten.
			const lamellen = zustaende.get(id)!.attributes.current_tilt_position !== undefined && ziel % 100 === 0 ? { current_tilt_position: ziel } : {};
			if (n === ziel) return setzen(id, ziel > 0 ? 'open' : 'closed', { current_position: ziel, ...lamellen });
			setzen(id, ziel > p ? 'opening' : 'closing', { current_position: n });
			spaeter(450, schritt);
		};
		spaeter(450, schritt);
	}

	/** Die Lamellen drehen sich in ein, zwei Sekunden. Gibt es nur sie, meldet der Antrieb dabei, dass er auf- oder zugeht, sonst nur, wie sie stehen. */
	const drehungen = new Map<string, number>();
	function drehen(id: string, service: string, neigung: number) {
		const nr = ++fahrt;
		drehungen.set(id, nr);
		const { current_tilt_position: steht, open_tilt_position: offen, closed_tilt_positions: zu, current_position } = zustaende.get(id)!.attributes as { current_tilt_position?: number; open_tilt_position: number; closed_tilt_positions: number[]; current_position?: number };
		if (steht === undefined) return;
		const ziel = service === 'open_cover_tilt' ? offen : service === 'close_cover_tilt' ? (steht > offen ? 100 : 0) : service === 'stop_cover_tilt' ? steht : neigung;
		// Ein Antrieb von Shelly meldet auch dann, dass er fährt, wenn sich an seinem Behang nur die Lamellen drehen.
		const [behang, meldet] = [current_position !== undefined, eintraege.find((e) => e.entity_id === id)?.platform === 'shelly'];
		const wie = (n: number) => (behang && !meldet ? zustaende.get(id)!.state : n !== ziel ? (Math.abs(ziel - offen) < Math.abs(steht - offen) ? 'opening' : 'closing') : (behang ? current_position === 0 : zu.includes(n)) ? 'closed' : 'open');
		const schritt = (n: number) => {
			if (drehungen.get(id) !== nr) return;
			setzen(id, wie(n), { current_tilt_position: n });
			if (n !== ziel) spaeter(300, () => schritt(Math.abs(ziel - n) <= 25 ? ziel : n + Math.sign(ziel - n) * 25));
		};
		schritt(steht);
	}

	const zuletzt_hell = new Map<string, number>();
	function wirken(domain: string, service: string, d: Record<string, unknown>, ids: string[]) {
		for (const id of ids) {
			const art = id.split('.')[0];
			if (taub.has(id)) continue;
			if (art === 'light') {
				const an = service === 'turn_on';
				const kann = (zustaende.get(id)!.attributes.supported_color_modes as string[])[0] !== 'onoff';
				const modi = zustaende.get(id)!.attributes.supported_color_modes as string[];
				// Wie eine echte Lampe: Ohne Angabe brennt sie so hell wie zuletzt, und eine andere Farbe ändert daran nichts.
				const hell = (d.brightness as number) ?? (d.brightness_pct !== undefined ? Math.round((d.brightness_pct as number) * 2.55) : (zustaende.get(id)!.state === 'on' ? (zustaende.get(id)!.attributes.brightness as number) : undefined) ?? zuletzt_hell.get(id) ?? 204);
				const farbe = !modi.includes('color_temp') ? {} : !an ? { color_mode: null, color_temp_kelvin: null, hs_color: null } : d.hs_color && modi.includes('xy') ? { color_mode: 'xy', hs_color: d.hs_color, color_temp_kelvin: null } : d.color_temp_kelvin ? { color_mode: 'color_temp', color_temp_kelvin: d.color_temp_kelvin, hs_color: [28.3, 65.3] } : zustaende.get(id)!.state === 'on' ? {} : { color_mode: 'color_temp', color_temp_kelvin: 2700, hs_color: [28.3, 65.3] };
				spaeter(80, () => {
					const davor = zustaende.get(id)!.attributes.brightness;
					if (typeof davor === 'number') zuletzt_hell.set(id, davor);
					if (kann && an) zuletzt_hell.set(id, hell);
					setzen(id, an ? 'on' : 'off', kann ? { brightness: an ? hell : undefined, ...farbe } : {});
				});
			} else if (service.includes('_cover_tilt')) drehen(id, service, Number(d.tilt_position));
			else if (art === 'cover') {
				if (service === 'stop_cover') {
					fahrten.set(id, ++fahrt);
					const z = zustaende.get(id)!;
					if (!z.attributes.assumed_state) setzen(id, z.attributes.current_position === undefined || Number(z.attributes.current_position) > 0 ? 'open' : 'closed');
				} else fahren(id, service === 'open_cover' ? 100 : service === 'close_cover' ? 0 : Number(d.position));
			} else if (art === 'lock' && zustaende.get(id)!.attributes.assumed_state) setzen(id, service === 'lock' ? 'locked' : 'unlocked');
			else if (art === 'lock' && service === 'open') {
				// Die Falle ist nur kurz gezogen, danach ist aufgeschlossen.
				setzen(id, 'opening');
				spaeter(1500, () => setzen(id, 'open'));
				spaeter(4500, () => zustaende.get(id)!.state === 'open' && setzen(id, 'unlocked'));
			} else if (art === 'lock') {
				setzen(id, service === 'lock' ? 'locking' : 'unlocking');
				spaeter(1500, () => setzen(id, service === 'lock' ? 'locked' : 'unlocked'));
			} else if (art === 'climate') {
				const { state, attributes } = zustaende.get(id)!;
				// Ein neues Ziel schaltet sie nicht ein, wie bei fast jeder Integration.
				if (service === 'set_temperature') setzen(id, state, { ...d });
				else setzen(id, service === 'turn_off' ? 'off' : (attributes.hvac_modes as string[]).includes('cool') ? 'cool' : 'heat', { hvac_action: service === 'turn_off' ? 'off' : 'idle' });
			} else if (['input_boolean', 'switch', 'fan', 'humidifier'].includes(art)) setzen(id, service === 'turn_on' ? 'on' : 'off');
			else if (art === 'vacuum') {
				if (service === 'start') spaeter(800, () => setzen(id, 'cleaning'));
				else {
					spaeter(500, () => setzen(id, 'returning'));
					spaeter(6000, () => zustaende.get(id)!.state === 'returning' && setzen(id, 'docked'));
				}
			}
			else if (art === 'valve') {
				// Wie das von Gardena: Es sagt erst nach ein paar Sekunden, dass es offen ist, und geht nach der Zeit von selbst zu.
				const offen = service !== 'close_valve';
				const ende = id.replace('valve.', 'sensor.') + '_ende';
				setzen(id, offen ? 'opening' : 'closing');
				spaeter(1200, () => {
					setzen(id, offen ? 'open' : 'closed');
					if (zustaende.has(ende)) setzen(ende, offen ? new Date(Date.now() + Number(d.duration ?? 3600) * 1000).toISOString() : 'unknown');
				});
			} else if (art === 'scene') {
				const l = [...zustaende.keys()].filter((x) => x.startsWith('light.') && eintraege.find((e) => e.entity_id === x)?.area_id === (id === 'scene.garten_an' ? 'garten' : 'wohnzimmer'));
				if (id === 'scene.alles_aus') wirken('light', 'turn_off', {}, [...zustaende.keys()].filter((x) => x.startsWith('light.')));
				else wirken('light', 'turn_on', { brightness_pct: id === 'scene.hell' ? 100 : id === 'scene.garten_an' ? 70 : 25 }, l);
			} else if (id === 'script.gute_nacht') {
				setzen(id, 'on', { last_triggered: new Date().toISOString() });
				spaeter(3000, () => zustaende.get(id)!.state === 'on' && setzen(id, 'off'));
				wirken('cover', 'close_cover', {}, ['cover.garagentor']);
				// Hus sieht nicht in ein Skript. Vor dem Riegel muss es selbst nach der Tür sehen (docs/einrichtung.md).
				if (zustaende.get('binary_sensor.garagentuer')?.state === 'off') wirken('lock', 'lock', {}, ['lock.garagentuer']);
				wirken('light', 'turn_off', {}, [...zustaende.keys()].filter((x) => x.startsWith('light.') && !['light.flur', 'light.nachttisch', 'light.ida_nachtlicht'].includes(x)));
				setzen('input_boolean.kameras', 'on');
				spaeter(60_000, () => wirken('light', 'turn_off', {}, ['light.flur']));
			} else if (art === 'media_player' && zustaende.get(id)!.attributes.device_class === 'tv') spaeter(900, () => setzen(id, service === 'turn_on' ? 'on' : 'off', { source: service === 'turn_on' ? 'HDMI 1' : undefined }));
			else if (art === 'media_player') {
				if (service === 'media_pause') setzen(id, 'paused');
				if (service === 'media_play') setzen(id, 'playing');
				if (service === 'volume_set') setzen(id, zustaende.get(id)!.state, { volume_level: d.volume_level });
				if (service === 'media_previous_track' || service === 'media_next_track') {
					const i = lieder.indexOf(String(zustaende.get(id)!.attributes.media_title));
					setzen(id, 'playing', { media_title: lieder[(i + (service === 'media_next_track' ? 1 : -1) + lieder.length) % lieder.length] });
				}
				if (service === 'turn_on') spaeter(1200, () => setzen(id, 'idle', { app_name: 'TV' }));
				if (service === 'turn_off') spaeter(500, () => setzen(id, 'off', { app_name: undefined, media_title: undefined }));
				if (service === 'select_source') spaeter(400, () => setzen(id, 'idle', { app_name: d.source, media_title: undefined }));
			} else if (art === 'remote') {
				const tv = zustaende.get('media_player.apple_tv')!;
				if (String(d.command) === 'play_pause' && tv.state !== 'off') setzen('media_player.apple_tv', tv.state === 'playing' ? 'paused' : 'playing');
			}
		}
		void domain;
	}

	/** Was `supported_features` dafür nennen muss. */
	const BRAUCHT: Record<string, number> = { 'cover.open_cover': 1, 'cover.close_cover': 2, 'cover.set_cover_position': 4, 'cover.stop_cover': 8, 'cover.open_cover_tilt': 16, 'cover.close_cover_tilt': 32, 'cover.stop_cover_tilt': 64, 'cover.set_cover_tilt_position': 128, 'lock.open': 1, 'climate.turn_on': 256, 'climate.turn_off': 128, 'media_player.turn_on': 128, 'media_player.turn_off': 256, 'vacuum.start': 8192, 'vacuum.return_to_base': 16 };
	/** Wie in Home Assistant: Kann eins der Ziele das nicht oder fehlt einem Schloss sein Code, geschieht gar nichts. */
	function ablehnen(domain: string, service: string, daten: Record<string, unknown>, ziel: string[]) {
		const braucht = BRAUCHT[`${domain}.${service}`];
		for (const id of ziel) {
			const at = zustaende.get(id)?.attributes ?? {};
			const nein = (translation_key: string, satz: string) => Object.assign(new Error(satz), { code: 'service_validation_error', translation_key });
			if (braucht && typeof at.supported_features === 'number' && !(at.supported_features & braucht)) throw nein('service_not_supported', `Entity ${id} does not support action ${domain}.${service}`);
			if (domain !== 'lock' || typeof at.code_format !== 'string') continue;
			const code = daten.code ?? (eintraege.find((e) => e.entity_id === id)?.options?.lock as { default_code?: string } | undefined)?.default_code ?? '';
			if (!new RegExp(at.code_format).test(String(code))) throw nein('add_default_code', `Code for ${id} doesn't match pattern ${at.code_format}`);
		}
	}

	/* ---------- Schnittstelle ---------- */
	const stoerung: Spielhaus['stoerung'] = { code: null, bei: null, stumm: null, unbekannt: new Set(), abweisen: null, startet: false, mitbenutzt: false, land: 'DE', zeitzone: 'Europe/Berlin', fahrenheit: false };
	const zigbee = new Map<string, { name: string; model: string; area_id: string | null }>();
	const kaputt = new Set<string>();
	const taub = new Set(['light.garage_decke']);
	const haengt = new Set<string>();
	const gefragt: string[] = [];
	const anmeldungen = { gut: 0, falsch: 0 };
	/** Der Status, mit dem es alles abweist, noch ehe es nach dem Token sieht. */
	const abgewiesen = () => (stoerung.abweisen && anmeldungen.falsch >= (stoerung.abweisen.ab ?? 0) ? stoerung.abweisen.status : null);
	const version = o.version ?? '2026.12.3';
	const nachgelesen: Spielhaus['nachgelesen'] = [];
	const termine: Spielhaus['termine'] = {};
	/** „Gute Nacht“ schließt ab und fährt das Tor zu. */
	const beruehrt: Spielhaus['beruehrt'] = new Map([['script.gute_nacht', { entity: ['cover.garagentor', 'lock.garagentuer', 'binary_sensor.garagentuer', 'input_boolean.kameras', 'light.flur'] }]]);
	const stunden: Spielhaus['stunden'] = new Map();
	const verlauf: Spielhaus['verlauf'] = new Map();
	const energie: Spielhaus['energie'] = {};
	const raumfuehler: Spielhaus['raumfuehler'] = {};
	/** Der Tag in Berlin, `n` Tage weiter. In UTC gerechnet wäre es kurz nach Mitternacht noch gestern. */
	const tag_plus = (n: number) => new Date(Date.parse(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Berlin' }).format(new Date())) + n * 86_400_000).toISOString().slice(0, 10);
	const termine_von = (z: string): Spielhaus['termine'][string] => termine[z] ?? [{ start: tag_plus(2), summary: 'Gelber Sack' }, { start: tag_plus(9), summary: 'Restmüll' }, { start: tag_plus(12), summary: 'Altpapier' }, { start: tag_plus(16), summary: 'Biotonne' }];
	const tageswerte = () => Array.from({ length: 6 }, (_, n) => ({ datetime: `${tag_plus(n)}T00:00:00+00:00`, condition: 'cloudy', templow: 3.6 + n / 2, temperature: 8.2 + n / 2 }));
	type Nachricht = { id: number; type: string } & Record<string, unknown>;
	function antworten(ws: WebSocket, m: Nachricht): unknown {
		gefragt.push(m.type);
		if (stoerung.unbekannt.has(m.type) || (SEIT[m.type] && aelter(version, SEIT[m.type]))) throw Object.assign(new Error('Unknown command.'), { code: 'unknown_command' });
		if (/^(history|logbook)\//.test(m.type)) nachgelesen.push({ type: m.type, ids: m.entity_ids as string[], von: Date.parse(String(m.start_time)) / 1000 });
		if (stoerung.bei?.frage === m.type) {
			const { tun } = stoerung.bei;
			stoerung.bei = null;
			tun();
		}
		switch (m.type) {
			case 'get_config':
				return { version, location_name: 'Spielhaus', latitude: 50.04, longitude: 9.96, country: stoerung.land, time_zone: stoerung.zeitzone, unit_system: { temperature: stoerung.fahrenheit ? '°F' : '°C' }, state: stoerung.startet ? 'STARTING' : 'RUNNING' };
			case 'auth/current_user':
				return { id: 'u1', name: 'Hus', is_owner: false, is_admin: false, credentials: [], mfa_modules: [] };
			case 'auth/refresh_tokens':
				return [{ id: 't1', type: 'long_lived_access_token', is_current: true }, ...(stoerung.mitbenutzt ? [{ id: 't2', type: 'normal', is_current: false }] : [])];
			case 'config/area_registry/list':
				return BEREICHE.map(([area_id, name, floor_id]) => ({ area_id, name, floor_id, temperature_entity_id: null, humidity_entity_id: null, ...raumfuehler[area_id] }));
			case 'config/floor_registry/list':
				return [{ floor_id: 'eg', name: 'Unten', level: 0 }, { floor_id: 'og', name: 'Oben', level: 1 }, { floor_id: 'dach', name: 'Dachboden', level: 2 }];
			case 'config/device_registry/list':
				return [...[...geraete].map(([id, g]) => ({ id, ...g })), ...[...zigbee].map(([id, z]) => ({ id, ...z, name_by_user: null, identifiers: [['mqtt', `zigbee2mqtt_${id}`]] }))];
			case 'config/entity_registry/list':
				return eintraege.map((e) => ({ ...(aelter(version, NUMMERN_SEIT) ? {} : { id: nummer_von(e) }), ...e }));
			case 'config/entity_registry/get': {
				const e = eintraege.find((x) => x.entity_id === m.entity_id);
				if (!e) throw Object.assign(new Error('Entity not found'), { code: 'not_found' });
				return { id: nummer_von(e), ...e };
			}
			case 'get_states':
				return [...zustaende].map(([entity_id, z]) => ({ entity_id, state: z.state, attributes: z.attributes, last_changed: new Date(z.seit * 1000).toISOString(), last_reported: z.last_reported }));
			case 'weather/subscribe_forecast':
				setImmediate(() => ws.send(JSON.stringify({ id: m.id, type: 'event', event: { type: 'daily', forecast: tageswerte() } })));
				return null;
			case 'subscribe_entities': {
				const ids = new Set(m.entity_ids as string[]);
				// Eine unmögliche Kennung, und Home Assistant lehnt das Ganze ab.
				for (const x of ids) if (!/^(?!.+__)(?!_)[\da-z_]+(?<!_)\.(?!_)[\da-z_]+(?<!_)$/.test(x)) throw Object.assign(new Error(`Entity ID ${x} is an invalid entity ID`), { code: 'invalid_format' });
				zuhoerer.add({ ws, id: m.id, ids });
				setImmediate(() => ws.send(JSON.stringify({ id: m.id, type: 'event', event: { a: Object.fromEntries([...ids].filter((x) => zustaende.has(x)).map((x) => [x, { s: zustaende.get(x)!.state, a: zustaende.get(x)!.attributes, lc: zustaende.get(x)!.seit }])) } })));
				return null;
			}
			case 'subscribe_events':
				register_hoerer.add({ ws, id: m.id, typ: String(m.event_type) });
				return null;
			case 'dreame_mower/map/subscribe':
			case 'dreame_mower/work_log/subscribe':
			case 'dreame_mower/work_log/details': {
				// Ohne ihn gibt es seine Integration nicht, und die Frage auch nicht.
				if (!rasmus) break;
				const senden = (event: Record<string, unknown>) => ws.send(JSON.stringify({ id: m.id, type: 'event', event }));
				const a = rasmus.antworten(m, senden)!;
				if (a.danach) setImmediate(a.danach);
				ws.on('close', () => rasmus!.weg(senden));
				return a.result;
			}
			case 'unsubscribe_events':
				for (const z of zuhoerer) if (z.ws === ws && z.id === m.subscription) zuhoerer.delete(z);
				return null;
			case 'media_player/browse_media': {
				const namen = zustaende.get(String(m.entity_id))?.attributes.source_list as string[] | undefined;
				if (m.media_content_id !== 'apps' || !namen) break;
				return { title: 'Apps', media_class: 'directory', media_content_type: 'apps', media_content_id: 'apps', children: namen.filter((n) => apps[n]).map((title) => ({ title, media_class: 'app', media_content_type: 'app', media_content_id: apps[title], can_play: true, can_expand: false })) };
			}
			case 'camera/stream': {
				const id = String(m.entity_id);
				if (!film.has(id)) throw Object.assign(new Error('Camera does not support play stream service'), { code: 'start_stream_failed' });
				return { url: `/api/hls/${film.get(id)}/master_playlist.m3u8` };
			}
			case 'search/related':
				return (m.item_type === 'script' && beruehrt.get(String(m.item_id))) || {};
			case 'energy/get_prefs': {
				if (energie.prefs) return energie.prefs;
				const leistung = (stat_rate: string) => (aelter(version, LEISTUNG_SEIT) ? {} : { stat_rate });
				const [bezug, einspeisung, netz] = [{ stat_energy_from: 'sensor.bezug' }, { stat_energy_to: 'sensor.einspeisung' }, leistung('sensor.netz_leistung')];
				return {
					energy_sources: [
						{ type: 'grid', ...(aelter(version, NETZ_IN_EINEM_SEIT) ? { flow_from: [bezug], flow_to: [einspeisung], ...(netz.stat_rate ? { power: [netz] } : {}) } : { ...netz, ...bezug, ...einspeisung }) },
						...(o.strom === 'ohne-sonne' ? [] : [{ type: 'solar', ...leistung('sensor.pv_leistung'), stat_energy_from: 'sensor.pv_energie' }]),
						...(o.strom === 'speicher' ? [{ type: 'battery', ...leistung('sensor.speicher_leistung'), stat_energy_from: 'sensor.speicher_heraus', stat_energy_to: 'sensor.speicher_hinein' }] : [])
					],
					device_consumption: VERBRAUCHER.map(([id, name]) => ({ stat_consumption: `sensor.${id}_energie`, ...leistung(`sensor.${id}_leistung`), name }))
				};
			}
			case 'energy/solar_forecast':
				return { e: { wh_hours: Object.fromEntries([0, 1].flatMap((n) => [9, 10, 11, 12, 13, 14].map((h) => [`${tag_plus(n)}T${String(h).padStart(2, '0')}:00:00+01:00`, n ? 640 : 380]))) } };
			case 'history/history_during_period': {
				const [von, bis] = [Date.parse(String(m.start_time)) / 1000, Date.parse(String(m.end_time)) / 1000];
				return Object.fromEntries(
					(m.entity_ids as string[]).map((e) => {
						const eigener = verlauf.get(e);
						if (eigener) return [e, eigener.filter((z) => z.lu < bis)];
						const war = erlebtes.get(e);
						// Was zu Beginn schon galt, steht mit dem Beginn da, wie in Home Assistant.
						if (war) return [e, [...war.filter((z) => z.lu <= von).slice(-1).map((z) => ({ s: z.s, lu: von })), ...war.filter((z) => z.lu > von && !(z.lu > bis)).map(({ s, lu }) => ({ s, lu }))]];
						if (!e.startsWith('sensor.')) return [e, [{ s: zustaende.get(e)?.state ?? 'off', lu: von }]];
						const l: { s: string; lu: number }[] = [];
						for (let t = von; t < Math.min(bis, jetzt()); t += 10) {
							const s = String(messwert(e, t));
							if (l.at(-1)?.s !== s) l.push({ s, lu: t });
						}
						return [e, l];
					})
				);
			}
			case 'logbook/get_events': {
				const von = Date.parse(String(m.start_time)) / 1000;
				// Der erste Zustand nach einem Aussetzer steht darin wie jeder andere, der erste überhaupt gar nicht.
				return (m.entity_ids as string[])
					.flatMap((id) => (erlebtes.get(id) ?? []).slice(1).map((z) => ({ when: z.lu, state: z.s, entity_id: id, ...z.grund })))
					.filter((z) => z.when >= von)
					.sort((a, b) => a.when - b.when);
			}
			case 'recorder/statistics_during_period': {
				const erster = Date.parse(String(m.start_time));
				// Je Stunde der billigste und der teuerste Preis: morgens um acht am teuersten, ab fünf Uhr nachmittags am billigsten.
				if (m.period === 'hour') {
					const preis = (h: number) => 1.739 + (h < 6 ? 0.06 : h < 9 ? 0.12 : h < 17 ? 0.05 : 0.01);
					const ueblich = Array.from({ length: 14 * 24 }, (_, i) => ({ start: erster + i * 3_600_000, min: preis(i % 24), max: preis(i % 24) + 0.02 }));
					return Object.fromEntries((m.statistic_ids as string[]).flatMap((s) => (stunden.has(s) ? [[s, stunden.get(s)!]] : s === 'sensor.tankstelle_super_e10' ? [[s, ueblich]] : [])));
				}
				const wert: Record<string, (n: number) => number> = { 'sensor.bezug': (n) => 14 + wuerfel(n + 3) * 12, 'sensor.einspeisung': (n) => (o.strom === 'ohne-sonne' ? 0 : wuerfel(n + 9) * 2.4), 'sensor.pv_energie': (n) => 3 + wuerfel(n + 5) * 7, 'sensor.speicher_heraus': (n) => 2 + wuerfel(n + 7) * 3, 'sensor.speicher_hinein': (n) => 2.3 + wuerfel(n + 7) * 3.3 };
				return Object.fromEntries((m.statistic_ids as string[]).map((s) => [s, Array.from({ length: 7 }, (_, n) => ({ start: erster + n * 86_400_000, change: wert[s]?.(n) ?? 0 }))]));
			}
			case 'call_service': {
				const [domain, service] = [String(m.domain), String(m.service)];
				const daten = (m.service_data ?? {}) as Record<string, unknown>;
				const ziel = ((m.target as { entity_id?: string[] })?.entity_id ?? []).slice();
				aufrufe.push({ domain, service, daten, ziel });
				if (SEIT[`${domain}.${service}`] && aelter(version, SEIT[`${domain}.${service}`])) throw Object.assign(new Error(`Service ${domain}.${service} not found.`), { code: 'not_found' });
				// Wie in Home Assistant: Scheitert eins der Ziele, scheitert der ganze Aufruf.
				if (ziel.some((z) => kaputt.has(z))) throw Object.assign(new Error('Das ging nicht.'), { code: 'home_assistant_error' });
				ablehnen(domain, service, daten, ziel);
				if (domain === 'pleje') {
					if (!pleje) throw Object.assign(new Error(`Action pleje.${service} not found`), { code: 'not_found' });
					return { context: {}, response: pleje.antworten(service, daten) };
				}
				if (domain === 'calendar') return { context: {}, response: Object.fromEntries(ziel.map((z) => [z, { events: termine_von(z) }])) };
				if (domain === 'weather') return { context: {}, response: Object.fromEntries(ziel.map((z) => [z, { forecast: tageswerte() }])) };
				befehl = { context_event_type: 'call_service', context_domain: domain, context_service: service, context_user_id: 'u1' };
				try {
					if (stoerung.code !== 'service_validation_error') wirken(domain, service, daten, ziel);
				} finally {
					befehl = undefined;
				}
				if (stoerung.code) {
					const code = stoerung.code;
					stoerung.code = null;
					throw Object.assign(new Error('Das Gerät hat\nnicht geantwortet.'), { code });
				}
				return { context: {}, response: null };
			}
		}
		throw Object.assign(new Error(`Spielhaus kennt ${m.type} nicht.`), { code: 'unknown_command' });
	}

	/** Kamera → der Schlüssel in der Adresse ihres Livebilds. Im Spielhaus kann sie es erst, wenn hier etwas steht. */
	const film = new Map<string, string>();
	const abrufe: string[] = [];
	const bremse: { film?: Promise<void> } = {};
	const FILM: Record<string, [typ: string, inhalt: string]> = {
		'master_playlist.m3u8': ['application/vnd.apple.mpegurl', '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100000,CODECS="avc1.4d401f"\nplaylist.m3u8\n'],
		'playlist.m3u8': ['application/vnd.apple.mpegurl', '#EXTM3U\n#EXT-X-VERSION:6\n#EXT-X-TARGETDURATION:2\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:2,\n./segment/0.m4s\n'],
		'init.mp4': ['video/mp4', 'init'],
		'segment/0.m4s': ['video/iso.segment', 'stueck'],
		'segment/0.1.m4s': ['video/iso.segment', 'teil']
	};
	const beantworten = (q: IncomingMessage, a: ServerResponse) => {
		const status = abgewiesen();
		if (status) return void a.writeHead(status).end();
		const ok = tokens.has((q.headers.authorization ?? '').replace(/^Bearer /, ''));
		if (q.headers.authorization) anmeldungen[ok ? 'gut' : 'falsch']++;
		const adresse = new URL(q.url ?? '/', 'http://spielhaus');
		abrufe.push(`${adresse.pathname}${adresse.search}`);
		const hls = /^\/api\/hls\/([^/]+)\/(.+)$/.exec(adresse.pathname);
		if (hls) {
			const f = [...film.values()].includes(hls[1]) ? FILM[hls[2]] : undefined;
			return void Promise.resolve(bremse.film).then(() => a.writeHead(f ? 200 : 404, { 'content-type': f?.[0] ?? 'text/plain' }).end(f?.[1] ?? 'weg'));
		}
		// Hier geht es nur mit einem WebSocket weiter.
		if (adresse.pathname === '/api/websocket') return void a.writeHead(400).end();
		// Daran erkennt Hus Home Assistant, bevor es ihm den Token zeigt.
		if (adresse.pathname === '/manifest.json') return void a.writeHead(200, { 'content-type': 'application/manifest+json' }).end(JSON.stringify({ name: 'Home Assistant' }));
		if (ok && adresse.pathname.startsWith('/api/calendars/')) {
			if (!adresse.searchParams.has('start') || !adresse.searchParams.has('end')) return void a.writeHead(400).end();
			const zeit = (t?: string) => t && (t.includes('T') ? { dateTime: t } : { date: t });
			const liste = termine_von(adresse.pathname.slice('/api/calendars/'.length));
			return void a.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(liste.map(({ start, end, summary }) => ({ start: zeit(start), end: zeit(end), summary }))));
		}
		const kamera = /^\/api\/camera_proxy\/(.+)$/.exec(adresse.pathname)?.[1];
		if (ok && kamera) {
			const da = zustaende.has(kamera) && kamera.startsWith('camera.');
			if (!da || kaputt.has(kamera)) return void a.writeHead(da ? 500 : 404).end();
			const groesse = (n: string, sonst: number) => Math.min(1920, Math.max(16, Number(adresse.searchParams.get(n)) || sonst));
			a.writeHead(200, { 'content-type': 'image/png' });
			return void a.end(gemalt(kamera, groesse('width', 1280), groesse('height', 720), Math.floor(jetzt())));
		}
		if (ok && adresse.pathname.startsWith('/api/image/serve/')) return void a.writeHead(200, { 'content-type': 'image/png' }).end(gemalt('camera.person', 256, 256, 0));
		a.writeHead(ok ? 200 : 401, { 'content-type': 'application/json' });
		a.end(JSON.stringify(ok ? { version, location_name: 'Spielhaus', components: ['light'] } : { message: 'Unauthorized' }));
	};
	const server = createServer(beantworten);
	const wss = new WebSocketServer({ server, path: '/api/websocket', verifyClient: (_, weiter) => weiter(!abgewiesen(), abgewiesen() ?? undefined) });
	let eingefroren = false;
	const leitung = (ws: WebSocket) => (ws as unknown as { _socket: { pause(): void; resume(): void } })._socket;
	const annehmen = (ws: WebSocket) => {
		if (eingefroren) return leitung(ws).pause();
		let drin = false;
		ws.send(JSON.stringify({ type: 'auth_required', ha_version: version }));
		ws.on('message', (roh) => {
			const m = JSON.parse(String(roh)) as Nachricht & { access_token?: string };
			if (!drin) {
				drin = m.type === 'auth' && tokens.has(m.access_token ?? '');
				anmeldungen[drin ? 'gut' : 'falsch']++;
				ws.send(JSON.stringify(drin ? { type: 'auth_ok', ha_version: version } : { type: 'auth_invalid', message: 'Invalid access token or password' }));
				if (!drin) ws.close();
				return;
			}
			if (m.type === 'ping') return ws.send(JSON.stringify({ id: m.id, type: 'pong' }));
			if (m.type === stoerung.stumm) return;
			const senden = (r: object) => (m.type === 'call_service' && haengt.has(String(m.service)) ? void setTimeout(() => senden(r), 5).unref() : ws.send(JSON.stringify({ id: m.id, type: 'result', ...r })));
			try {
				senden({ success: true, result: antworten(ws, m) });
			} catch (e) {
				const { code = 'unknown_command', translation_key, message } = e as Error & { code?: string; translation_key?: string };
				senden({ success: false, error: { code, message, ...(translation_key ? { translation_key } : {}) } });
			}
		});
		ws.on('close', () => {
			for (const z of zuhoerer) if (z.ws === ws) zuhoerer.delete(z);
			for (const z of register_hoerer) if (z.ws === ws) register_hoerer.delete(z);
		});
	};
	wss.on('connection', annehmen);
	const nummer = () => String((server.address() as AddressInfo).port);

	/* Der Zähler läuft. */
	let zaehlt = true;
	const zaehler = setInterval(() => {
		if (!zaehlt) return;
		for (const e of ['sensor.netz_leistung', 'sensor.pv_leistung', ...(o.strom === 'speicher' ? ['sensor.speicher_leistung'] : []), ...VERBRAUCHER.map(([id]) => `sensor.${id}_leistung`)]) setzen(e, String(messwert(e, jetzt())));
	}, 2000);
	zaehler.unref();

	return new Promise<Spielhaus>((bereit) =>
		server.listen(o.port ?? 0, '127.0.0.1', () => {
			offene_haeuser.set(nummer(), {
				annehmen: (ws) => {
					wss.clients.add(ws);
					ws.on('close', () => wss.clients.delete(ws));
					annehmen(ws);
				},
				weist_ab: () => !!abgewiesen(),
				beantworten
			});
			bereit({
				url: `http://127.0.0.1:${nummer()}`,
				aufrufe,
				gefragt,
				anmeldungen,
				tokens,
				stoerung,
				beruehrt,
				kaputt,
				taub,
				haengt,
				film,
				abrufe,
				bremse,
				termine,
				stunden,
				energie,
				raumfuehler,
				verlauf,
				apps,
				maeher: rasmus,
				pleje,
				zaehler_anhalten: () => void (zaehlt = false),
				zaehler_weiter: () => void (zaehlt = true),
				setzen,
				nachgelesen,
				erlebt,
				zigbee: (name, model, area_id = null) => {
					const device_id = `0x${zigbee.size + 1}`;
					zigbee.set(device_id, { name, model, area_id });
					register_melden('device', { action: 'create', device_id });
				},
				tauschen: (id, ...[manufacturer, model, model_id]) => {
					const geraet = eintraege.find((x) => x.entity_id === id)!.device_id!;
					const davor = geraete.get(geraet)!;
					geraete.set(geraet, { ...davor, manufacturer, model, model_id });
					register_melden('device', { action: 'update', device_id: geraet, changes: { manufacturer: davor.manufacturer, model: davor.model, model_id: davor.model_id } });
				},
				dazu: (id, state, attributes = {}, bereich, platform = 'demo', geraet = null, code) => {
					zustaende.set(id, { state, attributes, seit: jetzt() });
					for (const z of zuhoerer) if (z.ids.has(id)) z.ws.send(JSON.stringify({ id: z.id, type: 'event', event: { a: { [id]: { s: state, a: attributes, lc: jetzt() } } } }));
					if (bereich === undefined) return;
					if (geraet && !geraete.has(geraet)) geraete.set(geraet, { area_id: bereich });
					eintraege.push({ entity_id: id, area_id: bereich, device_id: geraet, platform, config_entry_id: null, entity_category: null, hidden_by: null, disabled_by: null, options: code ? { lock: { default_code: code } } : {} });
					register_melden('entity', { action: 'create', entity_id: id });
				},
				entfernen: (id) => {
					const zustand = zustaende.get(id);
					verschwinden(id);
					// Was in keinem Register steht, verschwindet auch dort leise.
					const i = eintraege.findIndex((x) => x.entity_id === id);
					if (i < 0) return;
					const [eintrag] = eintraege.splice(i, 1);
					if (zustand) entfernt.set(id, { eintrag, zustand });
					register_melden('entity', { action: 'remove', entity_id: id });
				},
				verstecken: (id) => {
					eintraege.find((x) => x.entity_id === id)!.hidden_by = 'user';
					register_melden('entity', { action: 'update', entity_id: id, changes: { hidden_by: null } });
				},
				an_geraet: (id, geraet) => {
					const eintrag = eintraege.find((x) => x.entity_id === id)!;
					const { device_id } = eintrag;
					eintrag.device_id = geraet;
					register_melden('entity', { action: 'update', entity_id: id, changes: { device_id } });
				},
				wieder: (id) => {
					const { eintrag, zustand } = entfernt.get(id)!;
					zustaende.set(id, zustand);
					eintraege.push(eintrag);
					register_melden('entity', { action: 'create', entity_id: id });
				},
				umbenennen: (alt, neu) => {
					const z = zustaende.get(alt)!;
					verschwinden(alt);
					zustaende.set(neu, z);
					for (const x of eintraege) if (x.entity_id === alt) x.entity_id = neu;
					register_melden('entity', { action: 'update', entity_id: neu, old_entity_id: alt, changes: { entity_id: alt } });
				},
				beschriften: (id, labels) => {
					const eintrag = eintraege.find((x) => x.entity_id === id)!;
					const davor = eintrag.labels ?? [];
					eintrag.labels = labels;
					register_melden('entity', { action: 'update', entity_id: id, changes: { labels: davor } });
				},
				anders: (id, changes, state, attributes) => {
					register_melden('entity', { action: 'update', entity_id: id, changes });
					if (attributes) setzen(id, state ?? zustaende.get(id)!.state, attributes);
				},
				zaehlen: () => ({ verbindungen: wss.clients.size, abos: zuhoerer.size }),
				starten: (id) => wirken('script', 'turn_on', {}, [id]),
				zustand: (id) => zustaende.get(id),
				abreissen: () => wss.clients.forEach((c) => c.terminate()),
				einfrieren: () => {
					eingefroren = true;
					wss.clients.forEach((c) => leitung(c).pause());
				},
				auftauen: () => void (eingefroren = false),
				neustart: () => {
					for (const z of zustaende.values()) z.seit = jetzt();
					wss.clients.forEach((c) => c.terminate());
				},
				schliessen: async () => {
					clearInterval(zaehler);
					rasmus?.beenden();
					uhren.forEach(clearTimeout);
					wss.clients.forEach((c) => c.terminate());
					offene_haeuser.delete(nummer());
					await new Promise((f) => server.close(f));
				}
			});
		})
	);
}

export type Spielhaus = {
	url: string;
	aufrufe: { domain: string; service: string; daten: Record<string, unknown>; ziel: string[] }[];
	/** Jede Frage über die Leitung, der Reihe nach: `get_states`, `config/entity_registry/list` … */
	gefragt: string[];
	/** Wie oft sich jemand gemeldet hat, über die Leitung oder über HTTP, mit einem Token, der gilt, und mit einem, der nicht gilt. */
	anmeldungen: { gut: number; falsch: number };
	tokens: Set<string>;
	/** Ein Skript, an Hus vorbei: Siri, ein Taster, eine Automation. */
	starten: (id: string) => void;
	/** Der nächste Auftrag endet mit diesem Fehler. Bei `service_validation_error` geschieht vorher nichts, sonst ist er schon ausgeführt, wie bei einem Gerät, das nicht bestätigt. */
	stoerung: {
		code: string | null;
		/** Sobald Hus das nächste Mal danach fragt, geschieht etwas, noch vor der Antwort. Wirft `tun`, ist das die Antwort. */
		bei: { frage: string; tun: () => void } | null;
		/** Auf diese Frage antwortet es nie. */
		stumm: string | null;
		/** Diese Fragen kennt es nicht. */
		unbekannt: Set<string>;
		/** Auf alles kommt nur dieser Status: 400, wenn es dem Proxy davor nicht traut, 403, wenn es den Rechner nach `ab` falschen Anmeldungen ausgesperrt hat (`login_attempts_threshold`). */
		abweisen: { status: 400 | 403; ab?: number } | null;
		/** Es antwortet schon, fährt aber noch hoch. */
		startet: boolean;
		/** Mit dem Benutzer von Hus ist noch jemand angemeldet. */
		mitbenutzt: boolean;
		/** Das Land und die Zeitzone, die in Home Assistant eingestellt sind. */
		land: string;
		zeitzone: string;
		/** Dort gilt Fahrenheit. */
		fahrenheit: boolean;
	};
	/** Was Home Assistant zu einem Skript nennt (`search/related`). Fehlt es hier, weiß es dazu nichts. */
	beruehrt: Map<string, Partial<Record<'entity' | 'device' | 'area' | 'floor' | 'label', string[]>>>;
	/** Entities, an denen jeder Aufruf scheitert. */
	kaputt: Set<string>;
	/** Entities, die jeden Aufruf annehmen und dann nichts tun, wie die Lampe in der Garage. */
	taub: Set<string>;
	/** Dienste, etwa `stop_cover`, die sofort wirken, auf die Home Assistant aber nicht antwortet, solange sie hier stehen. */
	haengt: Set<string>;
	/** Kamera → Schlüssel ihres Livebilds. Leer: Keine kann eins. */
	film: Map<string, string>;
	/** Was über HTTP kam, mit Abfrage. */
	abrufe: string[];
	/** Solange hier etwas steht, wartet jedes Stück vom Livebild darauf. */
	bremse: { film?: Promise<void> };
	/** Was ein Kalender nennt, statt des Üblichen. */
	termine: Record<string, { start: string; end?: string; summary: string }[]>;
	/** Was die Langzeitstatistik je Stunde von einem Sensor weiß, `start` in Millisekunden. */
	stunden: Map<string, { start: number; min: number; max: number }[]>;
	/** Was der Verlauf von einer Entity noch weiß, statt nur dem, was jetzt gilt. */
	verlauf: Map<string, { s: string; a?: Record<string, unknown>; lu: number }[]>;
	/** Ein anderes Energie-Dashboard als das übliche. */
	energie: { prefs?: { energy_sources?: Record<string, unknown>[]; device_consumption?: Record<string, unknown>[] } };
	/** Die Kennungen der Apps, Name → Kennung. Was ein Apple TV hat, steht in seiner `source_list`. Fehlt sie hier, nennt Home Assistant nur den Namen. */
	apps: Record<string, string>;
	/** Welcher Sensor in einem Bereich als sein Fühler eingetragen ist. */
	raumfuehler: Record<string, { temperature_entity_id?: string; humidity_entity_id?: string }>;
	/** Der Mähroboter, wenn einer da ist. */
	maeher?: Spielmaeher;
	/** Pleje, wenn es eingerichtet ist. */
	pleje?: Spielpleje;
	/** Der Stromzähler meldet nichts mehr, bis er weiterläuft. */
	zaehler_anhalten: () => void;
	zaehler_weiter: () => void;
	/** `seit` in Sekunden, sonst jetzt. */
	setzen: (id: string, state: string, attributes?: Record<string, unknown>, seit?: number) => void;
	/** Wonach jemand in Verlauf und Logbuch gefragt hat. */
	nachgelesen: { type: string; ids: string[]; von: number }[];
	/** Was mit einer Entity war, die ältesten Zustände zuerst: vor wie vielen Sekunden, welcher, und was das Logbuch als Ursache nennt. Ohne Ursache kennt Home Assistant keine. */
	erlebt: (id: string, l: [vor_s: number, state: string, grund?: Grund][]) => void;
	/** Ein Gerät, das nur Zigbee2MQTT kennt, etwa ein Taster ohne eigene Entity. */
	zigbee: (name: string, model: string, bereich?: string | null) => void;
	/** Am selben Platz steckt jetzt ein anderes Gerät. */
	tauschen: (id: string, manufacturer: string, model: string, model_id?: string) => void;
	/** Eine Entity, die es bisher nicht gab. Ohne `bereich` steht sie in keinem Register. `platform`: aus welcher Integration sie kommt, `geraet`: an welchem Gerät sie hängt, `code`: der Standardcode eines Schlosses. */
	dazu: (id: string, state: string, attributes?: Record<string, unknown>, bereich?: string | null, platform?: string, geraet?: string | null, code?: string) => void;
	entfernen: (id: string) => void;
	/** Jemand blendet sie dort aus. */
	verstecken: (id: string) => void;
	/** Sie hängt an diesem Gerät. */
	an_geraet: (id: string, geraet: string) => void;
	/** Was entfernt war, ist wieder da. Home Assistant erkennt es, und es bekommt dieselbe Nummer. */
	wieder: (id: string) => void;
	/** Wie in Home Assistant unter „Entitäts-ID“: Sie heißt anders, ihre Nummer im Register bleibt. */
	umbenennen: (alt: string, neu: string) => void;
	/** Sie trägt jetzt diese Labels. Ein Skript kann alles meinen, was eins davon hat (`beruehrt`). */
	beschriften: (id: string, labels: string[]) => void;
	/** Im Register steht etwas anderes, `changes` nennt davon den alten Wert, und gleich danach kommt der Zustand, wie bei einem Chromecast, der beim Abspielen vorspulen kann. */
	anders: (id: string, changes: Record<string, unknown>, state?: string, attributes?: Record<string, unknown>) => void;
	/** Wie viele Verbindungen offen sind und wie viele davon auf Entities hören. */
	zaehlen: () => { verbindungen: number; abos: number };
	zustand: (id: string) => Zustand | undefined;
	/** Alle Verbindungen kappen, als wäre das Netz weg. */
	abreissen: () => void;
	/** Home Assistant hängt: Es nimmt Verbindungen an, liest aber nichts, sagt nichts und legt auch nicht auf. */
	einfrieren: () => void;
	/** Neue Verbindungen gehen wieder. */
	auftauen: () => void;
	/** Home Assistant startet neu: Alle Zustände gelten danach seit eben. */
	neustart: () => void;
	schliessen: () => Promise<void>;
};

if (import.meta.url === `file://${process.argv[1]}`) {
	const zeit = (['tag', 'abend', 'weg'] as const).find((z) => process.argv.includes(z)) ?? 'tag';
	const port = Number(process.argv.find((a) => a.startsWith('--port='))?.slice(7) ?? 8124);
	const strom = (['speicher', 'ohne-sonne'] as const).find((z) => process.argv.includes(z));
	const version = process.argv.find((a) => a.startsWith('--version='))?.slice(10);
	const los = LAGEN.filter((x) => process.argv.includes(x));
	const s = await spielhaus({ port, zeit, strom, version, fremd: process.argv.includes('fremd'), geraete: los.length || process.argv.includes('geraete') ? los : undefined, stumm: process.argv.includes('stumm'), erlebt: true, wetter: true, pflege: true, maeher: { tag: 'maeht', abend: 'station', weg: 'steckt' }[zeit] as Lage });
	const sperrt_ab = process.argv.find((a) => a.startsWith('--sperrt-ab='))?.slice(12);
	if (sperrt_ab) s.stoerung.abweisen = { status: 403, ab: Number(sperrt_ab) };
	const vergisst = process.argv.find((a) => a.startsWith('--vergisst='))?.slice(11);
	if (vergisst) setTimeout(() => (s.stoerung.unbekannt.add(vergisst), s.anders('switch.kaffeemaschine', { name: null })), 30_000);
	console.log(`Spielhaus (${zeit}) unter ${s.url}, Token „${TOKEN}“.`);
}
