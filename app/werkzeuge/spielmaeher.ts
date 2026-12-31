/**
 * Der Mähroboter im Spielhaus. Er heißt Rasmus und versteht dieselben Fragen wie die Integration `dreame_mower`: Karte, Spur
 * und Stand als Ereignisse, dazu ein Fahrtenbuch. Sein Rasen sind zwei Stücke in werkzeuge/spielhaus.json, um die Bäume fährt er
 * herum. Er fährt in Echtzeit, bleibt stecken oder steht in der Station, je nachdem, was das Spielhaus gerade spielt.
 */
export const RASMUS = 'lawn_mower.rasmus';
/** Wo der Nullpunkt seiner Karte im Grundriss liegt und wie weit sie gedreht ist. Steht genauso in spielhaus.json. */
const [ORT, DREHUNG] = [[-2.6, 4.6], 90] as const;

type Punkt = [x: number, y: number];
type Roh = Record<string, unknown>;
export type Lage = 'maeht' | 'steckt' | 'station' | 'aus';

/** Vom Grundriss in seine Karte: Millimeter, nach oben gezählt. Hin und zurück ist dieselbe Rechnung. */
const in_karte = ([x, y]: Punkt): Punkt => {
	const a = (DREHUNG * Math.PI) / 180;
	const [dx, dy] = [x - ORT[0], y - ORT[1]];
	return [Math.round((dx * Math.cos(a) + dy * Math.sin(a)) * 1000), Math.round((dx * Math.sin(a) - dy * Math.cos(a)) * 1000)];
};

const RASEN: Punkt[][] = [
	[[-7.7, 4.8], [-1.9, 4.8], [-1.7, 5.6], [-0.7, 5.8], [-0.6, 8.7], [0.1, 9], [0.1, 11.1], [-7.7, 11.1]],
	[[6.3, 8.9], [12.6, 8.9], [12.6, 11.1], [6.3, 11.1]]
];
/** Stämme mit etwas Abstand. */
const BAEUME: [...Punkt, r: number][] = [[-5.2, 8.6, 0.55], [-2.05, 10.35, 0.45], [11.55, 10.35, 0.5]];
const [BREITE, WINKEL] = [0.24, 35];

/** Eine Fläche in Bahnen, eine hin, eine zurück. */
function bahnen(f: Punkt[]): Punkt[][] {
	const a = (WINKEL * Math.PI) / 180;
	const [c, s] = [Math.cos(a), Math.sin(a)];
	const hin = ([x, y]: Punkt): Punkt => [x * c + y * s, y * c - x * s];
	const her = ([u, v]: Punkt): Punkt => [u * c - v * s, u * s + v * c];
	const [g, b] = [f.map(hin), BAEUME.map(([x, y, r]) => [...hin([x, y]), r] as const)];
	const [von, bis] = [Math.min(...g.map((p) => p[1])), Math.max(...g.map((p) => p[1]))];
	const l: Punkt[][] = [];
	for (let v = von + BREITE / 2, n = 0; v < bis; v += BREITE, n++) {
		const schnitte = g.flatMap(([u0, v0], i) => { const [u1, v1] = g[(i + 1) % g.length]; return v0 < v !== v1 < v ? [u0 + ((u1 - u0) * (v - v0)) / (v1 - v0)] : []; }).sort((p, q) => p - q);
		let teile = Array.from({ length: schnitte.length >> 1 }, (_, i): Punkt => [schnitte[2 * i] + 0.1, schnitte[2 * i + 1] - 0.1]);
		for (const [bu, bv, r] of b) {
			const halb = Math.abs(v - bv) < r ? Math.sqrt(r * r - (v - bv) ** 2) : 0;
			if (halb) teile = teile.flatMap(([p, q]): Punkt[] => [[p, Math.min(q, bu - halb)], [Math.max(p, bu + halb), q]]);
		}
		teile = teile.filter(([p, q]) => q - p > 0.15);
		for (const [p, q] of n % 2 ? teile.reverse() : teile) l.push((n % 2 ? [[q, v], [p, v]] : [[p, v], [q, v]]).map((x) => her(x as Punkt)));
	}
	return l;
}
/** Die ganze Runde: Punkte alle halben Meter, `null`, wo er fährt, ohne zu mähen. */
const RUNDE: (Punkt | null)[] = RASEN.flatMap(bahnen).flatMap(([a, b], i, alle): (Punkt | null)[] => {
	const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.5);
	const davor = alle[i - 1]?.[1];
	const linie = Array.from({ length: n + 1 }, (_, j) => in_karte([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]));
	return davor && Math.hypot(a[0] - davor[0], a[1] - davor[1]) > 0.35 ? [null, ...linie] : linie;
});
const STATION = { x: 700, y: 0, angle: 0 };
const flach = (l: Punkt[]) => l.flatMap(in_karte);
const KARTE = { map_id: 1, name: 'Garten', zones: RASEN.map((f, i) => ({ id: i + 1, name: `Zone ${i + 1}`, area: 40, polygon: flach(f) })), no_go: [], paths: [] };

/** Je Runde: vor wie vielen Tagen, wie weit, wie lange, und was ihn aufhielt. */
const BUCH: [tage: number, anteil: number, minuten: number, ergebnis: string, codes: number[]][] = [[1, 1, 96, 'complete', []], [3, 0.42, 51, 'stopped', [2, 24]], [5, 1, 102, 'complete', []], [6, 0.71, 74, 'complete', [31, 24]], [8, 1, 97, 'complete', []], [10, 0.2, 18, 'stopped', []], [12, 1, 99, 'complete', []]];

export function spielmaeher(o: { lage: Lage; /** Wie weit er ist, 0 bis 1. */ anteil?: number; tempo?: number; zustand: (state: string) => void }) {
	const hoerer = new Set<{ was: 'map' | 'work_log'; senden: (e: Roh) => void }>();
	const beginn = Date.now() - 47 * 60_000;
	let lage = o.lage;
	let punkte = Math.max(2, Math.round(RUNDE.length * (o.anteil ?? 0.55)));
	/** Was die Hörer an Punkten schon haben. */
	let gesendet = 0;
	/** Was ein Test gerade anders haben will. */
	let eigen: { oben: Roh; state: Roh } = { oben: {}, state: {} };

	const spur = () => (lage === 'station' || lage === 'aus' ? [] : RUNDE.slice(0, punkte));
	const pfad = (keep = 0): Roh => ({ type: 'path', keep, points: spur().slice(keep) });
	function stand(): Roh {
		const da = RUNDE.slice(0, punkte).filter((p) => p !== null);
		const [[ax, ay], [x, y]] = [da.at(-2)!, da.at(-1)!];
		const [faehrt, daheim] = [lage === 'maeht', lage === 'station'];
		return {
			type: 'status',
			model: 'dreame.mower.spielhaus',
			maps: [{ id: 1, name: 'Garten', area: 80, selected: true }],
			mower: lage === 'aus' ? null : { x, y, heading: ((Math.atan2(y - ay, x - ax) * 180) / Math.PI + 360) % 360 },
			dock: lage === 'aus' ? null : STATION,
			docked: daheim,
			obstacles: [],
			...eigen.oben,
			state: {
				available: lage !== 'aus',
				status: faehrt ? 'mowing' : daheim ? 'charging_complete' : 'paused_due_to_errors',
				session_active: faehrt || lage === 'steckt',
				battery: daheim ? 100 : lage === 'aus' ? 2 : 61,
				progress: faehrt || lage === 'steckt' ? (100 * punkte) / RUNDE.length : null,
				session_minutes: faehrt || lage === 'steckt' ? Math.floor((Date.now() - beginn) / 60_000) : null,
				docking: daheim ? 'in_station' : lage === 'aus' ? null : 'out_of_station',
				codes: lage === 'aus' ? null : lage === 'steckt' ? [31] : faehrt ? [50] : [],
				...eigen.state
			}
		};
	}
	const an_alle = (was: 'map' | 'work_log', e: Roh) => hoerer.forEach((h) => h.was === was && h.senden(e));
	function melden() {
		an_alle('map', pfad(Math.min(gesendet, spur().length)));
		gesendet = spur().length;
		an_alle('map', stand());
	}
	const buch = () => ({ totals: null, refreshing: false, error: null, entries: BUCH.map(([tage, , minuten, result], i) => ({ start: Math.floor(new Date(new Date().setHours(9, 0, 0, 0)).getTime() / 1000) - tage * 86_400, duration: minuten, area: 40, mode: 'all_area', result, scheduled: true, file: `runde-${i}.json`, photos: 0, battery: null })) });

	/* Er fährt: alle drei Sekunden ein Stück weiter, am Ende von vorn. */
	const takt = setInterval(() => {
		if (lage !== 'maeht' || Object.keys(eigen.oben).length) return;
		punkte = punkte + 2 > RUNDE.length ? 2 : punkte + 2;
		if (punkte === 2) gesendet = 0;
		melden();
	}, 3000 * (o.tempo ?? 1));
	takt.unref();

	return {
		/** Die Antwort auf eine Frage und was danach von selbst kommt. `undefined`: Die Frage ist nicht für ihn. */
		antworten(m: { type: string } & Roh, senden: (e: Roh) => void): { result: unknown; danach?: () => void } | undefined {
			if (!m.type.startsWith('dreame_mower/')) return undefined;
			if (m.entity_id !== RASMUS) throw Object.assign(new Error(`${m.entity_id} is not a loaded Dreame mower`), { code: 'not_found' });
			switch (m.type) {
				case 'dreame_mower/map/subscribe':
					return { result: null, danach: () => { hoerer.add({ was: 'map', senden }); senden({ type: 'geometry', ...KARTE, other_maps: [] }); senden(pfad()); gesendet = spur().length; senden(stand()); } };
				case 'dreame_mower/work_log/subscribe':
					return { result: null, danach: () => { hoerer.add({ was: 'work_log', senden }); senden(buch()); } };
				case 'dreame_mower/work_log/details': {
					const [, anteil, , , codes] = BUCH[Number(/^runde-(\d+)\.json$/.exec(String(m.file))?.[1])] ?? [];
					if (anteil === undefined) throw Object.assign(new Error('This task is not in the work log'), { code: 'not_found' });
					return { result: { geometry: KARTE, faults: codes!.map((code) => ({ time: 0, code, description: '' })), tracks: [RUNDE.slice(0, Math.round(RUNDE.length * anteil))] } };
				}
			}
			throw Object.assign(new Error('Unknown command.'), { code: 'unknown_command' });
		},
		/** Wer nicht mehr zuhört. */
		weg: (senden: (e: Roh) => void) => hoerer.forEach((h) => h.senden === senden && hoerer.delete(h)),
		/** Etwas anderes spielen. `state` und der Rest gehen vor allem, was er sonst meldete. */
		spielen(neu: { lage?: Lage; punkte?: number; oben?: Roh; state?: Roh }) {
			if (neu.lage) lage = neu.lage;
			if (neu.punkte) punkte = neu.punkte;
			eigen = { oben: neu.oben ?? {}, state: neu.state ?? {} };
			o.zustand({ maeht: 'mowing', steckt: 'error', station: 'docked', aus: 'unavailable' }[lage]);
			melden();
		},
		/** Die Integration lädt neu. */
		schliessen: () => { an_alle('map', { type: 'closed' }); an_alle('work_log', { type: 'closed' }); hoerer.clear(); },
		hoeren_zu: () => hoerer.size,
		laenge: RUNDE.length,
		beenden: () => clearInterval(takt)
	};
}
export type Spielmaeher = ReturnType<typeof spielmaeher>;
