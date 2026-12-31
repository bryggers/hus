/**
 * Welche Apps in der Fernbedienung stehen: oben zwei große, wer mag drei, darunter bis zu vier kleine. Rein und getestet.
 *
 * In Home Assistant hat eine App nur einen Namen, bei Apple auch eine Kennung, `com.netflix.Netflix`. Gemerkt wird die Kennung: Benennt ein
 * Anbieter seine App um, bleibt sie stehen. Kennt Hus sie nicht, gilt der Name. Gestartet wird immer mit dem Namen (server/plan.ts).
 */
import { von_art, type Haus } from './haus';

export type Appbild = {
	/** Wie auf dem Fernseher, oder quadratisch wie auf dem iPhone. */
	art: 'breit' | 'quadrat';
	/** Mit jedem anderen Bild ein anderer, deshalb darf der Browser es behalten. */
	stand: string;
};
/** `id`: ihre Kennung, sonst der Name. */
export type App = { id: string; name: string; bild?: Appbild };
export type Reihe = 'gross' | 'klein';
/** Kennungen, die erste steht links. */
export type Appwahl = Record<Reihe, string[]>;
export type Apps = {
	/** Was Hus über die Apps auf den Fernsehern und über die gewählten weiß, je Name einmal. Heißt eine auf zwei Fernsehern verschieden, steht ihre Kennung zweimal da. */
	bekannt: App[];
	/** `null`: Es hat noch niemand gewählt. Dann stehen alle da. */
	wahl: Appwahl | null;
	/** Steigt mit jeder Änderung an der Auswahl um genau eins, sonst nie. Daran sieht eine Seite, ob jemand dazwischenkam, auch wenn es danach wieder aussieht wie davor. */
	stand: number;
};

export const REIHEN: readonly Reihe[] = ['gross', 'klein'];
/** Mehr passt nicht nebeneinander. */
export const PLAETZE: Record<Reihe, number> = { gross: 3, klein: 4 };
/** So viele große gibt es von selbst: Dann liegt jede genau über zwei kleinen. Die dritte kommt nur auf den eigenen Platz. */
export const GROSSE = 2;

const ist_eintrag = (w: unknown): w is string => typeof w === 'string' && w.length > 0 && w.length <= 155 && w === w.trim() && w.isWellFormed() && !w.includes('\0');
export function appwahl_lesbar(w: unknown): Appwahl | undefined {
	if (!w || typeof w !== 'object' || Array.isArray(w)) return undefined;
	const { gross = [], klein = [], ...fremd } = w as Record<string, unknown>;
	const passt = (l: unknown, reihe: Reihe): l is string[] => Array.isArray(l) && l.length <= PLAETZE[reihe] && l.every(ist_eintrag);
	if (Object.keys(fremd).length || !passt(gross, 'gross') || !passt(klein, 'klein')) return undefined;
	return new Set([...gross, ...klein]).size === gross.length + klein.length ? { gross, klein } : undefined;
}

/** Wie sie in Home Assistant heißt → was Hus sonst noch über sie weiß. */
export const app_namens = (name: string, bekannt: readonly App[]): App => bekannt.find((a) => a.name === name) ?? { id: name, name };
/** Ein Eintrag aus der Auswahl. In einer Datei steht dort vielleicht der Name. */
export const app_zu = (eintrag: string, bekannt: readonly App[]): App => bekannt.find((a) => a.id === eintrag) ?? app_namens(eintrag, bekannt);

/** Einstellungen, App Store und dergleichen braucht man selten, sie stehen hinten. */
const HINTEN = /^(einstellungen|settings|app.?store|computer|computers|tailscale|suchen|search|facetime)$/i;
const nach_name = (a: { name: string }, b: { name: string }) => Number(HINTEN.test(a.name)) - Number(HINTEN.test(b.name)) || a.name.localeCompare(b.name, 'de');
/** Alle Apps eines Fernsehers, solange niemand gewählt hat. */
export const sortiert = (namen: readonly string[]): string[] => namen.map((name) => ({ name })).sort(nach_name).map((a) => a.name);

/** Alle Apps aller Fernseher, jede einmal, die ohne Bild zuletzt. `dazu`: was außerdem darin stehen soll, auch wenn es gerade auf keinem ist. */
export function alle_apps(h: Pick<Haus, 'geraete' | 'apps'>, dazu: readonly App[] = []): App[] {
	const l = new Map<string, App>();
	for (const a of [...von_art(h as Haus, 'tv').flatMap((g) => (g.apps ?? []).map((n) => app_namens(n, h.apps.bekannt))), ...dazu]) if (!l.has(a.id)) l.set(a.id, a);
	return [...l.values()].sort((a, b) => Number(!a.bild) - Number(!b.bild) || nach_name(a, b));
}

/** Was davon auf diesem Fernseher ist. `null`: Es hat niemand gewählt, oder er hat keine davon. Dann stehen dort alle. */
export function regal({ bekannt, wahl }: Apps, namen: readonly string[]): Record<Reihe, App[]> | null {
	if (!wahl) return null;
	const da = namen.map((n) => app_namens(n, bekannt));
	const schon = new Set<string>();
	const reihe = (l: string[]) =>
		l.flatMap((e) => {
			const a = da.find((x) => x.id === e) ?? da.find((x) => x.name === e);
			return a && !schon.has(a.id) ? (schon.add(a.id), [a]) : [];
		});
	const r = { gross: reihe(wahl.gross), klein: reihe(wahl.klein) };
	return schon.size ? r : null;
}

/** Mit Kennungen, wo Hus sie kennt, und ohne Doppelte: Ein Name und seine Kennung meinen dieselbe App. */
export function bereinigt(w: Appwahl | null, bekannt: readonly App[]): Appwahl {
	const schon = new Set<string>();
	const reihe = (l: string[] = []) => l.map((e) => app_zu(e, bekannt).id).filter((id) => !schon.has(id) && !!schon.add(id));
	return { gross: reihe(w?.gross), klein: reihe(w?.klein) };
}
/** Die gespeicherte Auswahl zum Ändern. */
export const zum_aendern = ({ bekannt, wahl }: Apps): Appwahl => bereinigt(wahl, bekannt);
export const gleich = (a: Appwahl, b: Appwahl) => REIHEN.every((r) => a[r].length === b[r].length && a[r].every((id, i) => id === b[r][i]));

/** `nr` zählt ab null. */
export type Platz = { reihe: Reihe; nr: number };
export const platz_von = (w: Appwahl, id: string): Platz | null => REIHEN.map((reihe) => ({ reihe, nr: w[reihe].indexOf(id) })).find((p) => p.nr >= 0) ?? null;

/**
 * Ein Tipp auf eine App. Ist ein Platz gewählt, kommt sie dorthin, und stand sie schon woanders, tauschen die beiden. Ohne nimmt sie den
 * nächsten freien. Steht sie schon genau dort, oder ist keiner gewählt und sie ist dabei, geht sie heraus. `null`: Es ist keiner mehr frei.
 */
export function setzen(w: Appwahl, id: string, platz: Platz | null): Appwahl | null {
	const neu = { gross: [...w.gross], klein: [...w.klein] };
	const da = platz_von(w, id);
	if (da && (!platz || (da.reihe === platz.reihe && da.nr === platz.nr))) {
		neu[da.reihe].splice(da.nr, 1);
		return neu;
	}
	const frei = (reihe: Reihe, bis: number) => (w[reihe].length < bis ? { reihe, nr: w[reihe].length } : null);
	const ziel = platz ?? frei('gross', GROSSE) ?? frei('klein', PLAETZE.klein);
	if (!ziel) return null;
	const vorher = w[ziel.reihe][ziel.nr];
	if (da && vorher !== undefined) neu[da.reihe][da.nr] = vorher;
	else if (da) neu[da.reihe].splice(da.nr, 1);
	// Ganz hinten, sonst bliebe davor eine Lücke.
	neu[ziel.reihe][Math.min(ziel.nr, neu[ziel.reihe].length)] = id;
	return neu;
}

const GROESSE: Record<Reihe, string> = { gross: 'groß', klein: 'klein' };
/** „groß, Platz 1“ */
export const platz_text = (p: Platz) => `${GROESSE[p.reihe]}, Platz\u00a0${p.nr + 1}`;
/** Was ein Tipp geändert hat, für VoiceOver. */
export function was_geschah(vorher: Appwahl, nachher: Appwahl, id: string, name: (id: string) => string): string {
	const jetzt = platz_von(nachher, id);
	if (!jetzt) return `${name(id)} ist nicht mehr dabei.`;
	const andere = vorher[jetzt.reihe][jetzt.nr];
	const dort = andere !== undefined && andere !== id ? platz_von(nachher, andere) : null;
	return `${name(id)}: ${platz_text(jetzt)}.${dort ? ` ${name(andere)}: ${platz_text(dort)}.` : ''}`;
}

/** Unter dieser Adresse liefert Hus ihr Bild selbst aus (routes/fernbedienung/bilder). */
export const appbild_adresse = (a: App): string | null => (a.bild ? `/fernbedienung/bilder/${encodeURIComponent(a.id)}?v=${a.bild.stand}` : null);
