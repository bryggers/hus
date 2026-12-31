/**
 * Die Lamellen einer Jalousie oder eines Raffstores, wie Home Assistant sie kennt (dort „tilt“). In Hus ist 100 immer offen und 0 zu,
 * und meist sagt Home Assistant dasselbe. Manche drehen aber über die Mitte hinaus: Sie sind bei 50 offen und an beiden Enden zu.
 * Neuere Fassungen sagen dazu, wo offen ist (`open_tilt_position`). Umgerechnet wird nur hier, beim Lesen und beim Schicken.
 * Rein und getestet (tests/lamellen.test.ts).
 */
import type { Geraet } from '#lib/haus';
import type { HaZustand } from './modell';

/** Aus `CoverEntityFeature`. Den Behang bewegen OPEN, CLOSE und SET_POSITION, die Lamellen die anderen. */
const BEHANG = 1 | 2 | 4;
const [AUF, ZU, STOPP, STELLEN] = [16, 32, 64, 128];
/** Anders als beim Behang gilt hier nein, wenn Home Assistant nichts nennt: Die meisten haben keine. */
const kann = (z: HaZustand | undefined, was: number) => ((Number(z?.attributes.supported_features) || 0) & was) !== 0;
const zahl = (w: unknown) => (typeof w === 'number' && Number.isFinite(w) ? w : null);

/** Es gibt nur Lamellen zu drehen, etwa an einem Motor, den jemand nachgerüstet hat. Die gewöhnlichen Aktionen lehnt Home Assistant hier ab. */
export const nur_lamellen = (z: HaZustand | undefined) => kann(z, AUF | ZU | STELLEN) && !kann(z, BEHANG);
export const lamellen_stopp = (z: HaZustand | undefined) => kann(z, STOPP);

/** Wo etwas offen und wo es zu ist, sagt ein Antrieb, eine Gruppe aus ihnen nicht: Sie mittelt nur, wie weit. Sind sich alle darin einig, gilt es auch für sie. */
export function mit_enden(z: HaZustand | undefined, glieder: (HaZustand | undefined)[]): HaZustand | undefined {
	if (!z || z.attributes.open_tilt_position !== undefined || z.attributes.current_tilt_position === undefined || !glieder.length) return z;
	const [eins, ...andere] = glieder.map((g) => ({ open_tilt_position: g?.attributes.open_tilt_position, closed_tilt_positions: g?.attributes.closed_tilt_positions }));
	return eins.open_tilt_position !== undefined && andere.every((x) => JSON.stringify(x) === JSON.stringify(eins)) ? { ...z, attributes: { ...z.attributes, ...eins } } : z;
}

/** Wo sie zu und wo sie offen sind, in den Zahlen von Home Assistant. Sind beide Enden zu, gilt das, zu dem hin sie gerade stehen. */
function enden(z: HaZustand | undefined): [zu: number, offen: number] {
	const { current_tilt_position, open_tilt_position, closed_tilt_positions: zu } = z?.attributes ?? {};
	const roh = zahl(current_tilt_position) ?? 0;
	// Ältere Fassungen sagen nicht, wo offen ist. Nennen sie Lamellen trotz einer hohen Zahl geschlossen, sind auch die am oberen Ende zu.
	const offen = zahl(open_tilt_position) ?? (roh > 50 && z!.state === 'closed' && nur_lamellen(z) ? 50 : 100);
	const [unten, oben] = Array.isArray(zu) ? [zu.includes(0), zu.includes(100)] : [true, true];
	return [offen <= 0 || (oben && (roh > offen || !unten)) ? 100 : 0, offen];
}

/** Was am Gerät dazu steht. Leer: Er hat keine Lamellen. `geraten`: Home Assistant nimmt den Stand nur an. */
export function lamellen(z: HaZustand | undefined, geraten: boolean): Pick<Geraet, 'pos' | 'neigung' | 'neigbar' | 'nur_lamellen'> {
	const [roh, stellbar, nur] = [zahl(z?.attributes.current_tilt_position), kann(z, AUF | ZU | STELLEN), nur_lamellen(z)];
	if (roh === null && !stellbar) return {};
	const [zu, offen] = enden(z);
	// Dreht er über offen hinaus, ohne dort zu schließen, steht er so schräg wie auf der anderen Seite.
	const gleich = roh !== null && (zu ? roh < offen : roh > offen) ? 2 * offen - roh : roh;
	const stand = nur && !geraten ? ({ open: 100, closed: 0 } as Record<string, number>)[z!.state] : undefined;
	const neigung = gleich === null ? (stand ?? null) : Math.round(Math.min(100, Math.max(0, ((gleich - zu) / (offen - zu)) * 100)));
	return { neigung, ...(stellbar ? { neigbar: kann(z, STELLEN) ? 'genau' : 'ganz' } : {}), ...(nur ? { nur_lamellen: true, pos: neigung === null ? null : 0 } : {}) };
}

/** Was hinausgeht, damit sie danach so stehen. Wo ganz auf und ganz zu ist, weiß der Antrieb selbst am besten, wenn er dafür etwas Eigenes kennt. */
export function neigen(z: HaZustand | undefined, neigung: number): { service: string; daten?: Record<string, unknown> } {
	if (neigung >= 100 && kann(z, AUF)) return { service: 'open_cover_tilt' };
	if (neigung <= 0 && kann(z, ZU)) return { service: 'close_cover_tilt' };
	const [zu, offen] = enden(z);
	return { service: 'set_cover_tilt_position', daten: { tilt_position: Math.round(zu + ((offen - zu) * neigung) / 100) } };
}
