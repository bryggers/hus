import type { Geraet } from '#lib/haus';
import type { Musik, Musiktaste } from '#lib/musik';
import type { HaZustand } from './modell';

/** MediaPlayerEntityFeature in Home Assistant. Der HomePod kann andere Tasten als ein Radio über AirPlay. */
const PAUSE = 1, LAUTSTAERKE = 4, VORIGER = 16, NAECHSTER = 32, SPIELEN = 16384;
const text = (w: unknown) => typeof w === 'string' ? w.trim() : '';

function titel(z?: HaZustand): string {
	const name = text(z?.attributes.media_title);
	const wer = text(z?.attributes.media_artist);
	return [name, wer !== name && wer].filter(Boolean).join(' · ');
}

const rang = (z?: HaZustand) => {
	switch (z?.state) {
		case 'playing': return 4;
		case 'buffering': return 3;
		case 'paused': return 2;
		case 'unknown': case 'unavailable': case undefined: return 0;
		default: return 1;
	}
};

/** Meldet nur Music Assistant die Wiedergabe, gelten auch seine Tasten. Bei Gleichstand zählt das Gerät selbst. */
export function musik_lesen(g: Geraet, pod?: HaZustand, radio?: HaZustand, quelle?: string): Geraet {
	const extern = rang(radio) > Math.max(1, rang(pod));
	const z = extern ? radio : pod;
	if (!z || !rang(z)) return { ...g, an: false, weg: true };
	const an = z.state === 'playing', pause = z.state === 'paused', laedt = z.state === 'buffering';
	const aus = z.state === 'off' || z.state === 'standby';
	const a = z.attributes;
	const v = aus ? undefined : a.volume_level;
	const lautstaerke = typeof v === 'number' && v >= 0 && v <= 1 ? Math.round(100 * v) : undefined;
	const kann = Number.isSafeInteger(a.supported_features) && Number(a.supported_features) > 0 ? Number(a.supported_features) : 0;
	const tasten: Musiktaste[] = [];
	if (an && (kann & PAUSE)) tasten.push('pause');
	if (pause && (kann & SPIELEN)) tasten.push('fortsetzen');
	if (an && (kann & VORIGER)) tasten.push('voriger');
	if (an && (kann & NAECHSTER)) tasten.push('naechster');
	if (lautstaerke !== undefined && (kann & LAUTSTAERKE)) {
		if (lautstaerke > 0) tasten.push('leiser');
		if (lautstaerke < 100) tasten.push('lauter');
	}
	const musik: Musik = { pause, laedt, aus, stumm: !aus && (a.is_volume_muted === true || v === 0), lautstaerke, tasten, ...(extern && { quelle }) };
	const name = an || pause ? titel(z) || (an && radio?.state === 'playing' && titel(radio)) : '';
	return { ...g, weg: false, seit: z.seit, an, musik, ...(name && { text: name }) };
}
