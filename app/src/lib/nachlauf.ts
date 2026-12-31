/**
 * Was man mehrmals hintereinander antippt, geht erst hinaus, wenn der Finger kurz ruht. Verloren
 * geht es nicht: Wer vorher weiterblättert oder die App weglegt, schickt es damit ab. Der Auftrag
 * entsteht beim Tippen und nicht erst beim Senden, dann kann schon eine andere Seite offen sein.
 */
export function nachlauf(ms: number) {
	let uhr: ReturnType<typeof setTimeout> | undefined;
	let offen: (() => void) | null = null;
	/** Nicht länger warten. Steht nichts aus, geschieht nichts. */
	function jetzt() {
		clearTimeout(uhr);
		const tun = offen;
		offen = null;
		tun?.();
	}
	return {
		/** Ersetzt, was davor noch wartet. */
		spaeter(tun: () => void) {
			offen = tun;
			clearTimeout(uhr);
			uhr = setTimeout(jetzt, ms);
		},
		jetzt
	};
}
