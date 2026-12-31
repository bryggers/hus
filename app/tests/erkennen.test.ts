/** Was etwas ist, wenn Home Assistant es nicht sagt (lib/server/ha/erkennen.ts): nach Name, Raum und Herkunft, im Zweifel mit mehr Schutz. */
import { describe, expect, it } from 'vitest';
import { antrieb_erkennen, klingt_nach_innentuer, klingt_nach_oeffner, kontakt_klingt, nicht_am_haus, nur_licht } from '#lib/server/ha/erkennen';

const antrieb = (name: string, mehr: Partial<Parameters<typeof antrieb_erkennen>[0]> = {}) => {
	const { ist, weil } = antrieb_erkennen({ klasse: null, namen: [name], ...mehr });
	return weil ? `${ist}, ${weil}` : ist;
};

describe('Ein Antrieb', () => {
	const am_relais = { klasse: 'shutter', platform: 'shelly' };
	it('ist, was Home Assistant sagt, auch wenn der Name anders klingt', () => {
		for (const klasse of ['garage', 'gate', 'door']) expect(antrieb('Rollladen Küche', { klasse })).toBe('tor, klasse');
		expect([antrieb('Dach', { klasse: 'window' }), antrieb('Terrasse', { klasse: 'awning' }), antrieb('Bad', { klasse: 'shutter' }), antrieb('Bad', { klasse: 'blind' })]).toEqual(['fenster, klasse', 'markise, klasse', 'rollladen, klasse', 'rollladen, klasse']);
	});
	it.each([
		...['Garagentor', 'Garagentor links', 'Garagentoröffner', 'garagentoroeffner', 'Tor', 'Tor 1', 'Tor1', 'Hoftor', 'Einfahrtstor', 'Einfahrtstore', 'Eingangstor', 'Betriebstor', 'Schlosstor', 'Gartentor', 'Rolltor', 'Schiebetor', 'Werkstatttor', 'Haustor', 'Pforte', 'Gartenpforte', 'Gartenpförtchen', 'Toröffner', 'garage_toroffner'],
		...['Kipptor', 'Garagenkipptor', 'Klapptor', 'Schwenktor', 'Falttor', 'Werktor', 'Parktor', 'Törchen', 'Gartentörchen', 'Torflügel links', 'Torflügel rechts', 'Toranlage', 'Toreinfahrt', 'Schranke', 'Einfahrtsschranke', 'Parkplatzschranke'],
		...['Garage Door', 'GarageDoor', 'Driveway Gate', 'Gate', 'Roll-up Door', 'Overhead Door']
	])('heißt er „%s“, ist er ein Tor, auch an einem Shelly, für den alles Rollladen ist, und gegen eine Klasse, die etwas anderes sagt', (name) => {
		expect([antrieb(name), antrieb(name, am_relais), antrieb(name, { klasse: 'curtain', platform: 'tuya' })]).toEqual(['tor, name', 'tor, name', 'tor, name']);
	});
	it.each([
		...['Garage', 'Garage links', 'Doppelgarage', 'Einzelgarage', 'Tiefgarage', 'Carport', 'Einfahrt', 'Hofeinfahrt', 'Garageneinfahrt', 'Grundstückseinfahrt', 'Hofzufahrt', 'Auffahrt', 'Driveway'],
		...['Haustür', 'Haustüre', 'Haus-Tür', 'Garagentür', 'Garagentüre', 'Garage Tür', 'Gartentür', 'Hoftür', 'Kellertür', 'Nebentür', 'Hintertür', 'Eingangstür', 'Front Door', 'Back Door']
	])('„%s“ auch, solange die Klasse nichts anderes sagt: ohne eine und an einem Shelly. Sagt sie es, fragt Hus nach. Steht Rollladen dabei, ist er einer', (name) => {
		expect([antrieb(name), antrieb(name, am_relais), antrieb(name, { klasse: 'window', platform: 'zwave_js' }), antrieb(name, { klasse: 'shutter', platform: 'overkiz' }), antrieb(`Rollladen ${name}`, am_relais), antrieb(`Rollladen ${name}`)]).toEqual(['tor, name', 'tor, name', 'tor, name', 'rollladen', 'rollladen, name', 'rollladen, name']);
	});
	it('„Rollladenaktor“ sagt nur, was für ein Relais es ist', () => expect([antrieb('', { namen: ['Garagentür', 'rollladenaktor_3'], ...am_relais }), antrieb('Rollladenaktor Küche', am_relais)]).toEqual(['tor, name', 'rollladen']));
	it.each(['Schiebetür', 'Schiebetüre', 'Terrassentür', 'Balkontüre', 'Küche Tür', 'Patio Door'])('ohne Klasse ist „%s“ eine Tür. An einem Shelly heißt so eher der Rollladen davor, und Hus fragt', (name) => {
		expect([antrieb(name), antrieb(name, am_relais), antrieb(name, { klasse: 'shutter', platform: 'overkiz' })]).toEqual(['tor, name', 'rollladen', 'rollladen, klasse']);
	});
	it.each([
		...['Rollladen Küche', 'Rolladen Motor', 'Rollläden', 'Raffstore Wohnbereich 1', 'Storen Süd', 'Lamellenstoren', 'Sonnenstoren', 'Fensterstoren', 'Küchenstoren', 'Schlafzimmerstoren', 'Bürostoren', 'Fensterstore', 'Dachfensterrollo', 'Jalousie Büro', 'Living Room Blinds', 'Zip-Screen Süd']
	])('„%s“ ist einer, das sagt der Name. Danach muss niemand fragen', (name) => {
		expect([antrieb(name), antrieb(name, am_relais), antrieb(name, { klasse: 'blind', platform: 'knx' })]).toEqual(['rollladen, name', 'rollladen, name', 'rollladen, klasse']);
	});
	it.each(['Monitor', 'Ventilator', 'Projektor Leinwand', 'shellyplus2pm-a8032ab12345', 'Gateway', 'Stube', 'Kontor', 'Inventor', 'Kanal 2', 'Wohnzimmer links', 'Temperatur', 'Kulturraum'])('„%s“ klingt nach nichts. An einem Shelly nimmt Hus an, dass es ein Rollladen ist, weiß es aber nicht', (name) => {
		expect([antrieb(name), antrieb(name, am_relais), antrieb(name, { klasse: 'shutter', platform: 'overkiz' })]).toEqual(['rollladen', 'rollladen', 'rollladen, klasse']);
	});
	it('zählt auch der Name in Hus und die Kennung in Home Assistant', () => {
		expect(antrieb('Shelly 2PM', { namen: ['Shelly 2PM', 'cover.shelly_2pm', 'Hoftor'] })).toBe('tor, name');
		expect(antrieb('', { namen: ['Kanal 1', 'cover.garagentor', null] })).toBe('tor, name');
	});
	it('in der Garage ist er ein Tor, wenn Home Assistant nicht sagt, was er ist. Ein Rollladen, der dort so heißt, bleibt einer', () => {
		const in_garage = { garage: true };
		expect([antrieb('Kanal 1', in_garage), antrieb('Rollladen', in_garage), antrieb('Kanal 1', { ...in_garage, ...am_relais })]).toEqual(['tor, garage', 'tor, garage', 'tor, garage']);
		expect([antrieb('Rollladen Garage', { ...in_garage, ...am_relais }), antrieb('Kanal 1', { ...in_garage, klasse: 'shutter', platform: 'overkiz' })]).toEqual(['rollladen, name', 'rollladen, klasse']);
	});
	it('Z-Wave und Somfy MyLink nennen auch Rollläden „window“. Da zählt, ob er Fenster heißt, und sonst fragt Hus', () => {
		for (const platform of ['zwave_js', 'somfy_mylink']) expect([antrieb('Wohnzimmer links', { klasse: 'window', platform }), antrieb('Dachfenster Bad', { klasse: 'window', platform }), antrieb('Garagentor', { klasse: 'window', platform })], platform).toEqual(['rollladen', 'fenster, name', 'tor, name']);
		expect(antrieb('Wohnzimmer links', { klasse: 'window', platform: 'velux' })).toBe('fenster, klasse');
	});
	it('ohne Klasse heißt „Dachfenster“ Fenster, mit „Rollladen“ davor nicht', () => {
		expect(['Dachfenster', 'Oberlicht', 'Dachluke', 'Rollladen Dachfenster', 'Fensterladen links', 'Window Shade'].map((n) => antrieb(n))).toEqual(['fenster, name', 'fenster, name', 'fenster, name', 'rollladen, name', 'rollladen, name', 'rollladen, name']);
		expect(antrieb('Dachfenster', am_relais), 'Nennt das Relais es Rollladen, hängt er wohl davor. Sicher ist es nicht').toBe('rollladen');
	});
	it('eine Markise am Shelly ist trotzdem eine', () => {
		expect([antrieb('Markise', { klasse: 'shutter', platform: 'shelly' }), antrieb('Patio Awning')]).toEqual(['markise, name', 'markise, name']);
	});
	it('eine Gruppe hat nie eine Klasse. Nur ein klarer Name macht aus ihr ein Tor, sonst wären die Rollläden darin plötzlich welche', () => {
		const gruppe = { gruppe: true };
		expect([antrieb('Hoftor', gruppe), antrieb('Garage', { ...gruppe, garage: true }), antrieb('Fenster Süd', gruppe), antrieb('Rollläden und Garagentor', gruppe), antrieb('Markisen', gruppe)]).toEqual(['tor, name', 'rollladen', 'rollladen', 'rollladen, name', 'rollladen']);
	});
});

describe('Ein Schalter', () => {
	it.each([
		...['Türöffner', 'Tueroeffner', 'switch.tueroeffner', 'Summer', 'Türsummer Haustür', 'E-Öffner', 'Klingel und Türöffner', 'Tür auf', 'Türe auf', 'Türe öffnen', 'Öffne Haustür', 'Haustüre öffnen', 'Wohnungstüre öffnen', 'Eingangstüre öffnen', 'Kellertür öffnen', 'Kellertür aufschließen', 'Garagentür öffnen', 'Gartentür öffnen', 'Nebentür öffnen', 'Hintertür auf', 'Terrassentür öffnen', 'Seitentür öffnen', 'Tür unten entriegeln', 'Garage öffnen', 'Einfahrt öffnen'],
		...['Hoftor', 'Garagentor', 'Torrelais', 'Torimpuls', 'Tortaster', 'Torschalter', 'Garage Impuls', 'Schranke', 'Türschloss', 'Haustürschloss', 'Elektroschloss', 'Motorschloss', 'E-Schloss', 'Türverriegelung', 'Türriegel', 'Riegel Haustür', 'Haustür abschließen', 'Haupteingang Entsperren', 'Lichthof Türöffner', 'Türöffner Lys', 'Garage Gate Capteur', 'Sprechanlage Relais 2'],
		...['Door Opener', 'Buzzer', 'Doorbuzzer', 'Gate', 'Garage Door', 'Unlock Front Door', 'Front Door Lock', 'Door lock', 'Lock front door', 'Open front door', 'Open the garage', 'Intercom Open door', 'DoorBird Relay 1', 'DoorBird D2101V Relay 1', 'Main Entrance Unlock', 'Nuki Unlatch', 'Nuki Aufschließen', 'Smart Lock Aufsperren']
	])('„%s“ öffnet vermutlich eine Tür', (name) => {
		expect(klingt_nach_oeffner([name])).toBe(true);
	});
	it.each([
		...['Kaffeemaschine', 'Garagentor Licht', 'Hoftorbeleuchtung', 'Gate Light', 'Küchenschränke', 'switch.kuchenschranke', 'Gartenpumpe', 'Motor', 'Sommermodus', 'Gäste-Modus', 'Garage', 'Steckdose Weihnachtsbaum', 'Gateway', 'Wassereinlass', 'Einfahrt', 'Raumtemperatur', 'Child Lock', 'Kindersicherung', 'Schlosspark', 'Lichtschranke', 'Fixture', 'Moisture'],
		...['Haustür Klingel', 'Stern Haustür', 'Weihnachtsstern Haustür', 'Steckdose Haustür', 'Heizung Haustür', 'Bewegungserkennung Haustür', 'Kamera Gartentor', 'Pumpe Gartentor', 'Garagentor Benachrichtigung', 'Garagentor Meldung', 'Ventil Gartentor', 'Inventor', 'Front Door Camera']
	])('„%s“ nicht', (name) => {
		expect(klingt_nach_oeffner([name])).toBe(false);
	});
	it('Heißt er bloß „Haustür“, ist er vermutlich der Öffner. Raum, Zahl und was ein Relais sonst im Namen trägt, zählen nicht', () => {
		for (const name of ['Haustür', 'Haustüre', 'Kellertür', 'Tür', 'Front Door', 'Haustür 1', 'Haustür Relais', 'Haustür unten', 'Shelly Plus 1 Haustür', 'Gartenhaustür', 'Schloss', 'Flur Haustür', 'switch.flur_haustur']) expect(klingt_nach_oeffner([name], 'de', ['Flur']), name).toBe(true);
		expect(klingt_nach_oeffner(['Flur Haustür'], 'de', ['Diele']), 'Ein Wort, das niemand kennt, kann alles sein').toBe(false);
	});
	it('Jeder Name zählt für sich: Hängt am selben Relais das Treppenlicht, steckt das oft nur in der Kennung', () => {
		for (const l of [['Türöffner', 'treppenlicht_2'], ['Haustür öffnen', 'flurlampe_relay'], ['Garagentor', 'garagenlicht_2'], ['Kanal 2', 'treppenlicht_2', 'Türöffner']]) expect(klingt_nach_oeffner(l), l.join()).toBe(true);
		for (const l of [['Garagentor Licht', 'garagentor_licht'], ['Schränke', 'schranke'], ['Treppenlicht', 'treppenlicht_2']]) expect(klingt_nach_oeffner(l), l.join()).toBe(false);
	});
	it('In einem englischen Haus ist „Summer“ die Jahreszeit', () => expect([klingt_nach_oeffner(['Summer Mode'], 'en'), klingt_nach_oeffner(['Summer'], 'en-GB'), klingt_nach_oeffner(['Summer'], 'de-CH')]).toEqual([false, false, true]));
});

describe('Tore und Öffner in weiteren Sprachen', () => {
	it.each([
		...['Portail', 'Portillon côté rue', 'Porte de garage', 'cover.porte_garage', 'cover.porte_du_garage_2'],
		...['Garageport', 'Garageporten', 'Garasjeport', 'cover.garasje_port_1', 'Indkørselsport', 'Infartsgrind', 'Grind', 'Garageportöppnare', 'Garasjeportåpner'],
		...['Garagepoort', 'Garagedeur', 'Toegangspoort', 'Schuifpoort', 'Tuinhek', 'Poort', 'Garagepoortopener'],
		...['Cancello', 'Cancelletto', 'Portone', 'Apricancello', 'Porta del garage', 'Portón', 'Puerta de garaje', 'cover.puerta_garaje', 'cover.puerta_del_garaje'],
		...['Portão', 'cover.portao_2', 'Porta da garagem', 'cover.porta_garagem', 'Brama garażowa', 'cover.brama_wjazdowa', 'Furtka']
	])('„%s“ bezeichnet ein Tor, auch als Kennung und unabhängig von der Sprache des Hauses', (name) => {
		expect(antrieb(name, { klasse: 'shutter' })).toBe('tor, name');
		expect(klingt_nach_oeffner([name], 'en')).toBe(true);
	});
	it.each([
		...['Ouvre-porte', 'Gâche électrique', 'button.ouvrir_la_porte', 'Ouverture porte', 'Døråbner', 'switch.dorabner', 'Døråpner', 'Åpne døren', 'Dörröppnare', 'Öppna dörren', 'switch.dorroppnare', 'button.abn_doren', 'button.apne_dor', 'Öppna dörr'],
		...['Deuropener', 'Voordeur openen', 'Hekopener', 'Apriporta', 'Apri cancello', 'Apriportone', 'Abrepuertas', 'Abrir la puerta', 'Abre-portas', 'Abrir a porta'],
		...['Elektrozaczep', 'Otwórz drzwi', 'button.otworz_furtke', 'Otwórz bramę']
	])('„%s“ öffnet eine Tür oder ein Tor', (name) => expect(klingt_nach_oeffner([name])).toBe(true));
	it.each([
		...['Port', 'Port 2', 'Carport', 'Transport', 'Airport', 'Portal', 'PortailService', 'Rapport', 'Grinder', 'Supporto', 'Porta', 'Porte', 'Puerta', 'Portaombrelli', 'Poortverlichting', 'Garageportlys', 'Programowanie'],
		...['Éclairage du portail', 'switch.lumiere_portail', 'Garageport lys', 'Belysning grind', 'Verlichting poort', 'Luce cancello', 'Luz del portón', 'Iluminação portão', 'Oświetlenie bramy', 'Caméra portail', 'Alarm garageport', 'Sonnette portail', 'Capteur portillon', 'switch.belysning_garageport', 'Rollladen Garageport']
	])('„%s“ ist kein Öffner', (name) => expect(klingt_nach_oeffner([name])).toBe(false));
	it.each(['Porte d’entrée', 'Hoveddør', 'Ytterdörr', 'Voordeur', 'Porta d’ingresso', 'Puerta de entrada', 'Porta de entrada', 'Drzwi wejściowe'])('„%s“ allein klingt nach einem Eingang, mit „Rollladen“ davor nicht', (name) => {
		expect(klingt_nach_oeffner([name])).toBe(true);
		expect(klingt_nach_oeffner([`Stern ${name}`])).toBe(false);
		expect(antrieb(name)).toBe('tor, name');
		expect(antrieb(`Rollladen ${name}`)).toBe('rollladen, name');
		expect(antrieb(name, { klasse: 'shutter' })).toBe('rollladen');
	});
	it('erkennt den Namen eines Tors auch am Kontakt, die Beleuchtung daneben nicht', () => {
		expect(['Portail', 'Garageport', 'Éclairage portail'].map(kontakt_klingt)).toEqual(['tuer', 'tuer', null]);
	});
	it('wertet die Namen einzeln aus, bei einer gemischten Gruppe zählt auch der Rollladen', () => {
		const namen = ['Volets', 'cover.portail'];
		expect(antrieb('', { namen })).toBe('tor, name');
		expect(antrieb('', { namen, gruppe: true })).toBe('rollladen, name');
		expect(klingt_nach_oeffner(['Luce cancello', 'switch.apriporta'])).toBe(true);
	});
	it.each(['Volet roulant garage', 'Rolluik garage', 'Rullgardin garage', 'Tapparella garage', 'Persiana garaje', 'Roleta garażowa', 'Rollladen am Portail', 'Garageport Beleuchtung', 'PortailService', 'Garageportlys', 'Transport', 'Grinder'])('„%s“ ist kein Tor', (name) => {
		expect(antrieb_erkennen({ klasse: null, namen: [name] }).ist).toBe('rollladen');
	});
});

describe('Ein Kontakt ohne Klasse', () => {
	it('klingt nach Tür, Fenster oder Terrassentür', () => {
		expect(['Haustür', 'Haustüre', 'Türkontakt Keller', 'Dachbodenklappe', 'Front Door', 'Kontakt 3', 'Reedkontakt', 'Garagentor', 'Kipptor', 'Schranke Kontakt', 'Tür Heizungsraum'].map(kontakt_klingt)).toEqual(Array(11).fill('tuer'));
		expect(['Fenster Bad', 'Bedroom Window', 'Oberlicht'].map(kontakt_klingt)).toEqual(Array(3).fill('fenster'));
		expect(['Terrassentür', 'Balkontür links', 'Balkontüre', 'Terrasse Kontakt', 'Balkon offen', 'Terrasse Griff', 'Patio Door'].map(kontakt_klingt)).toEqual(Array(7).fill('terrasse'));
	});
	it.each([
		...['KNX 17 Status', 'Türklingel', 'Fenster Bad Batterie', 'Kühlschranktür', 'Temperatur', 'Bewegung Flur', 'Türschloss', 'Verbindung', 'Fensterputzer'],
		...['Balkonkraftwerk Netz', 'Balkonkraftwerk aktiv', 'Terrasse Regen', 'Terrassenheizung', 'Terrasse', 'Regenkontakt', 'Reedkontakt Gaszähler', 'Fensterbank feucht', 'Moisture']
	])('„%s“ nach nichts davon', (name) => expect(kontakt_klingt(name)).toBeNull());
});

it('Eine Tür im Bad oder Schlafzimmer führt vermutlich nicht nach draußen, die Haustür und die zum Balkon schon', () => {
	expect([klingt_nach_innentuer('Badtür', null), klingt_nach_innentuer('Tür', 'wc'), klingt_nach_innentuer('Kinderzimmertür', null), klingt_nach_innentuer('Tür', 'kind')]).toEqual([true, true, true, true]);
	expect([klingt_nach_innentuer('Haustür', 'flur'), klingt_nach_innentuer('Tür', 'flur'), klingt_nach_innentuer('Balkontür', 'schlafen'), klingt_nach_innentuer('Tür', 'garage'), klingt_nach_innentuer('Tür', null)]).toEqual([false, false, false, false, false]);
});

it('Woher etwas kommt: Hue stellt nur Licht, und das Schloss eines Autos ist keins am Haus', () => {
	expect(['hue', 'deconz', 'tuya', 'smartthings', 'mqtt', undefined].map(nur_licht)).toEqual([true, true, false, false, false, false]);
	expect(['teslemetry', 'wallbox', 'surepetcare', 'home_connect', 'tado', 'nuki', 'mqtt', undefined].map(nicht_am_haus)).toEqual([true, true, true, true, true, false, false, false]);
});
