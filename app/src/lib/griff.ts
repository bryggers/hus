/**
 * Es gilt, was beim Aufsetzen des Fingers dastand.
 *
 * Ein Knopf wechselt in Hus von selbst seine Bedeutung: Das Tor bleibt stehen, und aus „Stopp“ wird „Schließen“,
 * jemand macht Licht, und aus „An“ wird „Alle aus“. Liegt der Finger da schon darauf, täte er beim Loslassen das
 * Gegenteil. Rückt eine Liste nach, liegt unter ihm sogar der Knopf einer anderen Zeile.
 *
 * `use:griff={was}` lässt nur den Klick durch, bei dem Finger und Knopf noch dasselbe meinen. `was` ist alles, wovon
 * abhängt, was der Knopf tut. Mit `ruhe` nimmt er nach einem Wechsel so lange (ms) und solange die Liste rückt gar
 * keinen Finger an: Wer ihn einen Augenblick später aufsetzt, zielte noch auf das, was vorher dort stand, und der
 * zweite Tipp eines Doppeltipps auch. Mit `neu` ruht er auch gleich nach dem Erscheinen: Dort stand eben noch ein anderer.
 * „Stopp“ bekommt nie eine. Mit `frei` legt sich auch kein Hinweis darüber, wie bei „Stopp“: Wer nacheinander in zwei Zimmern das Licht
 * ausmacht, träfe beim zweiten sonst das „Rückgängig“ vom ersten.
 *
 * Wer doppelt tippt, meint einmal. Geht mit dem ersten Tipp der Knopf oder gleich die ganze Zeile, wie „Alle aus“ auf
 * „Jetzt“, träfe der zweite, was dort zum Vorschein kommt: die nächste Zeile oder „Rückgängig“ unten. Deshalb gilt dort
 * so lange nichts anderes, nur „Stopp“.
 *
 * Knapp daneben zählt wie sonst: Der Browser sucht selbst in der Nähe nach dem Knopf, und „Stopp“ darf nie am
 * Zielen scheitern. Tastatur und VoiceOver setzen keinen Finger auf. Ihr Klick geht immer durch.
 */
import type { Action } from 'svelte/action';

type Bedeutung = string | { was: string; ruhe?: number; neu?: boolean; frei?: boolean };
const lesen = (b: Bedeutung) => (typeof b === 'string' ? { was: b, ruhe: 0, neu: false, frei: false } : { was: b.was, ruhe: b.ruhe ?? 0, neu: !!b.neu, frei: !!b.frei });

/** Jeder Knopf sagt, was er gerade hieße. `null`: Er nimmt im Moment keinen Finger an. */
const alle = new Map<HTMLElement, () => string | null>();
/** Welche davon kein Hinweis verdecken soll. */
const freie = new Set<HTMLElement>();
const freihalten = (knopf: HTMLElement, frei: boolean) => void (frei ? freie.add(knopf) : freie.delete(knopf));
/** Was in der Nähe war, als der Finger zuletzt aufsetzte, und was dort dastand. */
let finger = new Map<HTMLElement, string | null>();

/** So weit daneben darf er aufsetzen. Liegt er schon auf einem Knopf, meint er kaum den daneben, es sei denn ganz dicht am Rand. */
const NAH_PX = 28;
const DICHT_PX = 14;
const abstand_zu = (r: DOMRect, x: number, y: number) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
const abstand = (el: HTMLElement, x: number, y: number) => abstand_zu(el.getBoundingClientRect(), x, y);
function aufgesetzt({ clientX, clientY, pointerType }: PointerEvent) {
	womit = pointerType;
	const nah = [...alle].map(([knopf, was]) => ({ knopf, was, weg: abstand(knopf, clientX, clientY) }));
	const grenze = nah.some((n) => n.weg === 0) ? DICHT_PX : NAH_PX;
	finger = new Map(nah.filter((n) => n.weg <= grenze).map((n) => [n.knopf, n.was()]));
}
/** Der letzte Handgriff: wann, wohin getippt wurde, und wo der Knopf da stand. */
let eben: { um: number; x: number; y: number; knopf: HTMLElement; dort: DOMRect } | null = null;
/** Womit zuletzt jemand aufsetzte. */
let womit = '';
function doppelt(e: MouseEvent) {
	if (!eben || performance.now() - eben.um > RUHE_MS || Math.hypot(e.clientX - eben.x, e.clientY - eben.y) > NAH_PX) return;
	// Drückt VoiceOver etwas, sieht das am Mac aus wie ein Mausklick, aber nie wie ein doppelter.
	if (e.detail === 0 || (womit === 'mouse' && e.detail < 2)) return;
	const ziel = e.target as Node;
	const anderer = [...alle].find(([k]) => k.contains(ziel));
	// Ob er selbst noch einmal gilt, entscheidet der Knopf.
	if (eben.knopf.contains(ziel) || anderer?.[1]() === 'stopp') return;
	// Die nächste Lampe gleich daneben war auch vorher schon da.
	if (anderer && abstand_zu(eben.dort, e.clientX, e.clientY)) return;
	e.preventDefault();
	e.stopImmediatePropagation();
}

let horcht = false;
function horchen() {
	if (horcht) return;
	horcht = true;
	window.addEventListener('pointerdown', aufgesetzt, true);
	window.addEventListener('click', doppelt, true);
}

/** Schiebt sich in dieser Liste gerade eine Zeile auf oder zu? Was nur blinkt oder ausblendet, zählt nicht, das macht das CSS. */
const rueckt = (el: HTMLElement) => !!el.closest?.('.liste')?.getAnimations?.({ subtree: true }).some((a) => !('animationName' in a) && !('transitionProperty' in a));

export const griff: Action<HTMLElement, Bedeutung> = (knopf, anfang) => {
	let { was, ruhe } = lesen(anfang);
	let seit = lesen(anfang).neu ? performance.now() : -Infinity;
	horchen();
	alle.set(knopf, () => (ruhe && (performance.now() - seit < ruhe || rueckt(knopf)) ? null : was));
	freihalten(knopf, lesen(anfang).frei);
	const klick = (e: MouseEvent) => {
		// Ohne Finger, oder der zweite Klick, den ein Label an seinen Schalter weiterreicht (lib/haptik.ts).
		if (e.detail === 0 || (e.target as Element).matches?.('.spuerbar input')) return;
		if (finger.get(knopf) === was) {
			eben = { um: performance.now(), x: e.clientX, y: e.clientY, knopf, dort: knopf.getBoundingClientRect() };
			return;
		}
		e.preventDefault();
		e.stopImmediatePropagation();
	};
	knopf.addEventListener('click', klick, true);
	return {
		update(neu) {
			const davor = was;
			({ was, ruhe } = lesen(neu));
			freihalten(knopf, lesen(neu).frei);
			if (was !== davor) seit = performance.now();
		},
		destroy() {
			alle.delete(knopf);
			freie.delete(knopf);
			knopf.removeEventListener('click', klick, true);
		}
	};
};

/** Liegt an dieser Stelle oder dicht daneben ein „Stopp“? Den verdeckt nichts, auch nicht für einen Augenblick (components/Hinweis.svelte). */
export function stopp_bei(stelle: Element | null | undefined): boolean {
	const s = stelle?.getBoundingClientRect();
	if (!s) return false;
	const nah = (k: DOMRect) => k.left <= s.right + NAH_PX && k.right >= s.left - NAH_PX && k.top <= s.bottom + NAH_PX && k.bottom >= s.top - NAH_PX;
	return [...alle].some(([knopf, was]) => was() === 'stopp' && nah(knopf.getBoundingClientRect()));
}

/** So weit über einem „Stopp“ bleibt frei. */
const LUFT_PX = 12;
/** Wie weit muss, was hier liegt, nach oben, damit es kein „Stopp“ verdeckt und nichts, was frei bleiben soll? `schon`: So weit ist es bereits oben (components/Hinweis.svelte). */
export function ueber_stopp(stelle: DOMRect, schon = 0): number {
	const [oben, unten] = [stelle.top + schon, stelle.bottom + schon];
	const im_weg = (hoch: number) => (k: DOMRect) => k.left < stelle.right && k.right > stelle.left && k.top < unten - hoch && k.bottom > oben - hoch;
	const stopps = [...alle].filter(([knopf, was]) => was() === 'stopp' || freie.has(knopf)).map(([knopf]) => knopf.getBoundingClientRect());
	let hoch = 0;
	// Über dem ersten liegt vielleicht noch einer.
	for (let k; (k = stopps.find(im_weg(hoch))); ) hoch = unten - k.top + LUFT_PX;
	return hoch;
}

/** Ist das ein „Stopp“? */
export const ist_stopp = (ziel: EventTarget | null): boolean => [...alle].some(([knopf, was]) => was() === 'stopp' && knopf.contains(ziel as Node | null));

/** So lange nimmt ein Knopf nichts an, der eben noch etwas anderes hieß und etwas in Bewegung setzt oder löscht. */
export const RUHE_MS = 600;
