/**
 * Alle Symbole mit ihrem Namen als ein Bild für die Anleitung (docs/einrichtung.md). Nach einem neuen Symbol laufen lassen:
 *
 *   node --experimental-strip-types werkzeuge/symbolblatt.ts
 */
import { writeFileSync } from 'node:fs';
import { SYMBOLE, type Symbolpfad } from '../src/lib/symbole.ts';

/** So sucht man sie. Was hier nicht steht, kommt ans Ende: Das meiste davon sind Knöpfe der App. */
const GRUPPEN: [titel: string, namen: string[]][] = [
	['Licht und Szenen', ['licht', 'licht-decke', 'licht-pendel', 'licht-steh', 'licht-tisch', 'licht-strahler', 'licht-band', 'licht-schrank', 'funkeln', 'mond', 'nacht', 'sonne']],
	['Geräte', ['waschmaschine', 'trockner', 'spuelmaschine', 'backofen', 'kaffee', 'fernseher', 'homepod', 'pumpe', 'maeher', 'sauger', 'napf', 'heizung', 'ventilator', 'befeuchter', 'warmwasser', 'waermepumpe', 'thermometer', 'energie', 'netz', 'solar', 'usv', 'zapfsaeule', 'schalter', 'aus']],
	['Türen und Rollläden', ['fenster-zu', 'fenster-gekippt', 'fenster-offen', 'terrasse-zu', 'terrasse-gekippt', 'terrasse-offen', 'tuer-zu', 'tuer-offen', 'tor-zu', 'tor-offen', 'schloss', 'schloss-offen', 'rollladen-auf', 'rollladen-halb', 'rollladen-zu', 'markise']],
	['Haus und Alltag', ['person', 'personen', 'kamera', 'kamera-aus', 'schild', 'klingel', 'muell', 'kalender', 'uhr', 'baum', 'rauch', 'wasser', 'gas', 'alarm', 'warnung', 'erledigt']],
	['Wetter', ['heiter', 'wolke', 'nebel', 'regen', 'gewitter', 'schnee', 'wind']]
];
/** Das trägt ein fremdes Zeichen, und Hus nimmt es von selbst. */
const OHNE = ['appletv'];
const [SPALTEN, BREIT, HOCH, RAND] = [6, 126, 82, 18];

const teile = (p: Symbolpfad) => (Array.isArray(p) ? p : [typeof p === 'string' ? { d: p } : p]) as { d: string; versatz?: [number, number]; gerade?: true; umriss?: number }[];
const zeichnen = (p: Symbolpfad) => teile(p).map((t) => `<path d="${t.d}"${t.umriss ? ` class="u" stroke-width="${t.umriss}"` : ''}${t.gerade ? ' fill-rule="evenodd"' : ''}${t.versatz ? ` transform="translate(${t.versatz.join(' ')})"` : ''}/>`).join('');

export function symbolblatt(): string {
	const alle = Object.keys(SYMBOLE);
	const genannt = new Set([...GRUPPEN.flatMap(([, l]) => l), ...OHNE]);
	let y = RAND;
	const aus: string[] = [];
	for (const [titel, namen] of [...GRUPPEN, ['Aus der App selbst', alle.filter((n) => !genannt.has(n))] as const]) {
		const da = namen.filter((n) => alle.includes(n));
		aus.push(`<text class="t" x="${RAND}" y="${y + 18}">${titel}</text>`);
		y += 32;
		da.forEach((n, i) => {
			const [mx, oben] = [RAND + (i % SPALTEN) * BREIT + BREIT / 2, y + Math.floor(i / SPALTEN) * HOCH];
			aus.push(`<svg x="${mx - 17}" y="${oben + 6}" width="34" height="34" viewBox="0 0 56 56">${zeichnen((SYMBOLE as Record<string, { strich: Symbolpfad }>)[n].strich)}</svg><text x="${mx}" y="${oben + 58}">${n}</text>`);
		});
		y += Math.ceil(da.length / SPALTEN) * HOCH + 14;
	}
	const breite = 2 * RAND + SPALTEN * BREIT;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${breite} ${y}" width="${breite}" height="${y}" role="img" aria-label="Alle Symbole von Hus mit ihrem Namen">
<style>rect{fill:#fff}path{fill:#1c1c1e}.u{fill:none;stroke:#1c1c1e;stroke-linejoin:round;stroke-linecap:round}text{font:13px -apple-system,system-ui,sans-serif;fill:#1c1c1e;text-anchor:middle}.t{font-size:14px;font-weight:600;fill:#66666a;text-anchor:start}@media(prefers-color-scheme:dark){rect{fill:#1c1c1e}path{fill:#f2f2f7}.u{fill:none;stroke:#f2f2f7}text{fill:#f2f2f7}.t{fill:#98989f}}</style>
<rect width="${breite}" height="${y}" rx="26"/>
${aus.join('\n')}
</svg>
`;
}

if (import.meta.main) writeFileSync(new URL('../../docs/bilder/symbole.svg', import.meta.url), symbolblatt());
