/**
 * Eine Schlange: Was hineinkommt, läuft nacheinander, in der Reihenfolge, in der es kam.
 * Scheitert eins, gehen die anderen trotzdem. Für alles, was erst liest und dann schreibt:
 * Zwei auf einmal überschrieben sich sonst still. Ein Prozess, also reicht der Speicher.
 */
export function schlange() {
	let dran: Promise<unknown> = Promise.resolve();
	return <T>(tun: () => Promise<T>): Promise<T> => {
		const r = dran.then(tun);
		dran = r.catch(() => undefined);
		return r;
	};
}
