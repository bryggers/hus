/**
 * Sichert je Sache eins nach dem anderen und danach nur noch den letzten Wunsch. Wer einen Namen ändert und gleich
 * wieder zurück, während der erste noch unterwegs ist, meint den zweiten, auch wenn er hier noch so dasteht wie vorher.
 */
export function letzter_wunsch(sichern: (was: string, wert: string) => Promise<unknown>) {
	const laufend = new Map<string, { wert: string; danach: string | null; fertig: Promise<void> }>();
	return {
		laeuft: (was: string) => laufend.has(was),
		/** Fertig, wenn nichts mehr offen ist. */
		sichern(was: string, wert: string): Promise<void> {
			const davor = laufend.get(was);
			if (davor) {
				davor.danach = wert === davor.wert ? null : wert;
				return davor.fertig;
			}
			const lauf = { wert, danach: null as string | null, fertig: Promise.resolve() };
			laufend.set(was, lauf);
			lauf.fertig = (async () => {
				try {
					for (;;) {
						await sichern(was, lauf.wert);
						if (lauf.danach === null) return;
						[lauf.wert, lauf.danach] = [lauf.danach, null];
					}
				} finally {
					laufend.delete(was);
				}
			})();
			return lauf.fertig;
		}
	};
}
