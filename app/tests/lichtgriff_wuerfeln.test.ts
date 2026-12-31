/**
 * Gewürfelte Handgriffe an einer Ecke, an einem Regler für mehrere Lampen und an den einzelnen im Blatt, dazwischen eine Szene, der Taster,
 * ein Ausfall und Zeit, die vergeht. Nach jedem wird gegen eine einfache Regel geprüft, was die Lampen dann tun müssen.
 */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Geraet } from '#lib/haus';
import { lichtgriff } from '#lib/lichtgriff';
import { dimmbar, hell, stand, verteilt } from '#lib/raumlicht';
import type { Auftrag, Werte } from '#lib/vorab';
import { g } from './hilfe';
import { GEDULD, gewuerfelt } from './zufall';

beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-29T18:00:00+01:00') }));
afterEach(() => void vi.useRealTimers());

type Licht = Record<string, number>;
const gleich = (a: Licht, b: Licht, um = 0) => Object.keys(b).every((k) => Math.abs((a[k] ?? 0) - b[k]) <= um && !a[k] === !b[k]);

function spiel(samen: number, alle: boolean) {
	let s = samen;
	const wurf = (n: number) => (s = (s * 48271) % 2147483647) % n;
	const zahl = () => (wurf(3) ? 1 + wurf(100) : 1 + wurf(9));
	const namen = Array.from({ length: 2 + wurf(4) }, (_, i) => `${samen}${alle ? 'r' : 'e'}_${i}`);
	/** Was die Lampen selbst zuletzt wussten. */
	const eigen = new Map<string, number>(namen.map((k) => [k, zahl()]));
	let l: Geraet[] = namen.map((k) => {
		const [kann, an] = [!!wurf(5), !!wurf(3)];
		return g(k, 'licht', { dimmbar: kann, an, hell: an && kann ? eigen.get(k)! : null });
	});
	const setzen = (k: string, w: number | true | null) => {
		if (typeof w === 'number' && w) eigen.set(k, w);
		l = l.map((x) => (x.id !== k ? x : { ...x, an: !!w, hell: w && x.dimmbar ? (w === true ? eigen.get(k)! : w) : null, seit: !!x.an === !!w ? x.seit : Date.now() / 1000 }));
	};
	const live = {
		uhrzeit: () => new Date(),
		tun(a: Auftrag) {
			for (const k of a.werte ? Object.keys(a.werte) : (a.ziele ?? [a.id])) {
				if (l.find((x) => x.id === k)!.weg) continue;
				setzen(k, a.werte ? a.werte[k] || null : a.was === 'hell' ? a.wert || null : a.was === 'an' ? true : null);
			}
		}
	};
	const gruppen = (): Geraet[][] => (alle ? [l] : l.map((x) => [x]));
	const hand = lichtgriff(() => `spiel/${samen}/${alle}`, gruppen, live, alle);
	const jetzt = (): Licht => Object.fromEntries(l.filter((x) => !x.weg).map((x) => [x.id, hell(x)]));
	const da = () => l.filter((x) => !x.weg);

	/** Das Licht, das ein Tipp aus dem Dunkeln zurückbringen muss, solange es seitdem niemand anders angefasst hat. */
	let vorher: Licht | null = null;
	/** Alle Lichter, seit zuletzt jemand anders verstellt hat: Von einem davon aus muss gerechnet sein. Von welchem genau, prüft lichtgriff.test.ts. */
	let lichter: Geraet[][][] = [];
	/** Um ein Prozent verstellt, darf es weiter als dasselbe Licht gelten. */
	function anfassen(davor: Licht) {
		if (!Object.values(davor).some(Boolean)) {
			// Bei einem Regler für mehrere brennt danach jede, und die vorher aus war, im Mittel der anderen.
			for (const r of alle ? lichter.flat() : []) {
				const an = r.filter((x) => x.dimmbar && hell(x) && x.id in davor);
				if (an.length && an.length < r.length) lichter.push([r.map((x) => (hell(x) ? x : { ...x, weg: !(x.id in davor), an: true, hell: an.reduce((n, y) => n + hell(y), 0) / an.length }))]);
			}
			lichter = lichter.slice(-60);
			return;
		}
		if (!lichter.some((x) => gleich(Object.fromEntries(x.flat().map((y) => [y.id, hell(y)])), davor, 1))) lichter = [];
		lichter.push(gruppen());
	}
	const spur: string[] = [];
	const pruefe = (gut: boolean, was: string) => {
		if (!gut) throw new Error(`${was}\n${spur.slice(-10).join('\n')}\nSamen ${samen}, ${alle ? 'Regler' : 'Ecke'}, jetzt ${JSON.stringify(jetzt())}`);
	};
	for (let i = 0; i < 40; i++) {
		if (!da().length) l = l.map((x) => ({ ...x, weg: false }));
		const [davor, brennt] = [jetzt(), stand(gruppen()) > 0];
		// Niemand ist mit allem sofort fertig.
		vi.setSystemTime(Date.now() + 4000);
		const was = wurf(12);
		if (was < 5) {
			// Ein Zug über ein paar Zwischenwerte, manchmal abgebrochen.
			const [werte, weg] = [Array.from({ length: 1 + wurf(4) }, () => (wurf(5) ? zahl() : 0)), !wurf(5)];
			if (brennt && !dimmbar(gruppen())) continue;
			anfassen(davor);
			hand.beginnen();
			for (const w of werte) hand.stellen(w);
			if (weg) hand.abbrechen();
			else hand.fertig();
			const ziel = werte.at(-1)!;
			spur.push(`gezogen ${werte.join(' ')}${weg ? ', abgebrochen' : ''}: ${JSON.stringify(davor)} -> ${JSON.stringify(jetzt())}`);
			if (weg) {
				pruefe(gleich(jetzt(), davor), 'Abgebrochen heißt wie davor');
				continue;
			}
			if (!ziel) {
				pruefe(Object.values(jetzt()).every((x) => !x), 'Auf 0 ist alles aus');
				if (brennt) vorher = davor;
				continue;
			}
			pruefe(!da().some((x) => x.dimmbar) || Math.abs(stand(gruppen()) - ziel) <= 1, `Es steht, wo der Finger war: ${ziel}`);
			if (brennt) {
				for (const x of da()) pruefe(!!jetzt()[x.id] === !!davor[x.id], 'Was aus war, bleibt aus, und was brannte, brennt');
				const passt = (soll: Werte) => da().every((x) => !x.dimmbar || !davor[x.id] || Math.abs(hell(x) - Number(soll[x.id] ?? 0)) <= 2);
				const ohne_weg = (x: Geraet[][]) => x.map((r) => r.map((y) => ({ ...y, weg: y.weg || !(y.id in jetzt()) })));
				pruefe(lichter.some((x) => passt(verteilt(ohne_weg(x), ziel))), 'Das Verhältnis bleibt');
			} else {
				if (alle) pruefe(Object.values(jetzt()).every(Boolean), 'Ein Regler macht alle an');
			}
		} else if (was < 8) {
			anfassen(davor);
			hand.schalten();
			spur.push(`getippt: ${JSON.stringify(davor)} -> ${JSON.stringify(jetzt())}`);
			if (brennt) {
				pruefe(Object.values(jetzt()).every((x) => !x), 'Ein Tipp macht aus');
				vorher = davor;
			} else {
				pruefe(Object.values(jetzt()).some(Boolean), 'Ein Tipp macht an');
				if (alle) pruefe(Object.values(jetzt()).every(Boolean), 'Ein Regler macht alle an');
				if (vorher && Object.values(vorher).some(Boolean)) pruefe(Object.entries(vorher).every(([k, w]) => (w ? jetzt()[k] === w : alle || !jetzt()[k])), `Es kommt das Licht von vorher: ${JSON.stringify(vorher)}`);
			}
		} else if (was === 8) {
			// Der Regler einer einzelnen Lampe im Blatt.
			const k = namen[wurf(namen.length)];
			const eine = lichtgriff(() => k, () => [l.filter((x) => x.id === k)], live, true);
			if (l.find((x) => x.id === k)!.weg) continue;
			if (wurf(2) && l.find((x) => x.id === k)!.dimmbar) eine.stellen(zahl());
			else eine.schalten();
			spur.push(`einzeln ${k}: ${JSON.stringify(davor)} -> ${JSON.stringify(jetzt())}`);
			if (!gleich(jetzt(), davor)) vorher = null;
		} else if (was === 9) {
			vi.setSystemTime(Date.now() + 3600_000);
			for (const k of namen) if (wurf(2)) setzen(k, wurf(3) ? zahl() : null);
			vi.setSystemTime(Date.now() + 3600_000);
			spur.push(`Szene: ${JSON.stringify(davor)} -> ${JSON.stringify(jetzt())}`);
			if (!gleich(jetzt(), davor)) vorher = null;
		} else if (was === 10) {
			vi.setSystemTime(Date.now() + 1000 * wurf(7200));
		} else if (wurf(2)) {
			// Eine fällt aus oder kommt wieder, mal wie vorher und mal aus.
			l = l.map((x) => (wurf(3) ? x : x.weg && wurf(2) ? { ...x, weg: false, an: false, hell: null } : { ...x, weg: !x.weg }));
			spur.push(`Ausfall: ${JSON.stringify(davor)} -> ${JSON.stringify(jetzt())}`);
			vorher = null;
		}
		if (was < 8 && stand(gruppen())) lichter.push(gruppen());
	}
}

/** Gründlicher, nach einer Änderung an lichtgriff.ts: `WUERFEL=1-20000 npx vitest run tests/lichtgriff_wuerfeln.test.ts` */
it.each([['Ecke', false], ['Regler für mehrere', true]] as const)('%s, viele gewürfelte Folgen', { timeout: GEDULD }, (_, alle) => gewuerfelt(1500, (_r, start) => spiel(start * 7919, alle)));
