/** Würfel für die Tests: Bei gleichem Anfang fällt immer dasselbe, sonst ließe sich ein Fehler nicht wiederholen. */
export function wuerfel(anfang: number) {
	let a = anfang >>> 0;
	const zahl = () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
	};
	const ganz = (von: number, bis: number) => von + Math.floor(zahl() * (bis - von + 1));
	const eins = <T>(l: readonly T[]): T => l[ganz(0, l.length - 1)];
	const mal = (wie_oft: number) => zahl() < wie_oft;
	const einige = <T>(l: readonly T[], wie_oft = 0.5): T[] => l.filter(() => mal(wie_oft));
	return { zahl, ganz, eins, mal, einige };
}
export type Wuerfel = ReturnType<typeof wuerfel>;

/** Welche Startwerte dran sind: eins bis `anzahl`. Mit `WUERFEL=17` nur der eine, mit `WUERFEL=1-5000` genau diese (docs/tests.md). */
const GEWUENSCHT = /^(\d+)(?:-(\d+))?$/.exec(process.env.WUERFEL ?? '');
export function startwerte(anzahl: number): number[] {
	const [von, bis] = GEWUENSCHT ? [Number(GEWUENSCHT[1]), Number(GEWUENSCHT[2] ?? GEWUENSCHT[1])] : [1, anzahl];
	return Array.from({ length: bis - von + 1 }, (_, i) => von + i);
}
/** Sucht sich jemand die Startwerte selbst aus, dauert es so lange, wie es dauert, und nicht jede Lage muss vorkommen. */
export const AUSGESUCHT = !!GEWUENSCHT;
export const GEDULD = AUSGESUCHT ? 3_600_000 : 60_000;

/** Einmal mit jedem Startwert. Scheitert einer, steht im Fehler, welcher, und wie man genau den noch einmal sieht. */
export async function gewuerfelt(anzahl: number, tun: (r: Wuerfel, start: number) => unknown) {
	for (const start of startwerte(anzahl)) {
		try {
			await tun(wuerfel(start), start);
		} catch (e) {
			if (e instanceof Error) e.message = `Startwert ${start}, allein mit WUERFEL=${start}: ${e.message}`;
			throw e;
		}
	}
}
