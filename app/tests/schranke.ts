/**
 * Hält einen Auftrag mittendrin an, bis der Test ihn weiterlässt, etwa während Hus ihn aufschreibt. Mit einer festen Zeit dafür fiele
 * er um, sobald der Rechner viel zu tun hat. Ohne Einfuhren, damit `vi.hoisted` sie laden kann, bevor etwas nachgebaut ist.
 */
export function schranke() {
	let zu: PromiseWithResolvers<void> | null = null;
	let davor = 0;
	return {
		/** Steht im nachgebauten Teil: Hier geht es erst weiter, wenn sie offen ist. */
		async durch() {
			if (!zu) return;
			davor++;
			await zu.promise;
		},
		/** Was ab jetzt kommt, bleibt davor stehen. */
		schliessen() {
			zu ??= Promise.withResolvers();
			davor = 0;
		},
		/** Wartet, bis so viele davorstehen. */
		async steht(n = 1) {
			for (const ende = Date.now() + 15_000; davor < n; await new Promise((f) => setTimeout(f, 5))) if (Date.now() > ende) throw new Error('Es kam nichts bis zur Schranke.');
		},
		oeffnen() {
			zu?.resolve();
			zu = null;
		}
	};
}
