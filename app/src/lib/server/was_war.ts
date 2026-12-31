/**
 * „Was war“: die letzten Änderungen eines Geräts und wodurch, aus Verlauf und Logbuch von
 * Home Assistant. Gelesen wird nur, wenn jemand die Seite öffnet, und nur dieses eine Gerät.
 * Zuerst der Verlauf, dann das Logbuch, aber nur so weit zurück, wie die Liste reicht: Bei einer
 * Lampe am Bewegungsmelder sind das ein paar Stunden statt aller Tage.
 *
 * Hinaus gehen fertige Worte (ha/ursachen.ts), nie eine Kennung oder ein Benutzer.
 */
import { hat_verlauf, type Liste, type WasWar } from '#lib/was_war';
import { isNull } from 'drizzle-orm';
import { gemerkt } from './abruf';
import { db } from './db';
import { benutzer } from './db/schema';
import { strom_von, verlauf_aus_strom } from './durchgaenge';
import type { Leitung } from './ha/leitung';
import type { Def } from './ha/modell';
import { mit_ausfaellen, vorgaenge, type Logzeile, type Umfeld, type Verlaufszeile } from './ha/ursachen';
import { zugang_herkunft } from './ha/zugang';
import { alle_bereiche, def_von, dreht_auch, dreht_nur, entity_info, namen_der_personen, noetig, nur_angenommen, teile_von, zigbee_geraet } from './haus';

/** Beim Schloss die Hälfte davon, und die andere für seine Tür. */
const ANZAHL = 20;
/** Weiter fragt Hus nicht, auch wenn jemand ein Jahr aufhebt. Üblich sind zehn Tage. */
const RUECKBLICK_S = 31 * 86_400;
/** `geduld`: So lange wartet der Tipp höchstens, für alle Fragen zusammen. `frisch`: So lange gilt dieselbe Antwort, wenn jemand neu lädt oder zwei hinsehen. Millisekunden, kürzer nur in den Tests. */
export const FRIST = { geduld: 5000, frisch: 3000 };

/** Ob es zu diesem Gerät etwas zu lesen gibt. Was Hus nicht zeigt, auch nicht: Sonst ließe sich hier der Verlauf jeder Person abfragen. */
export const zu_lesen = (id: string): Def | null => {
	const d = def_von(id);
	return d && hat_verlauf(d) ? d : null;
};

/** Als wer Hus in Home Assistant angemeldet ist, einmal je Verbindung gefragt. */
const eigene = new WeakMap<Leitung, Promise<string | null>>();
function eigener_benutzer(l: Leitung, ms: number): Promise<string | null> {
	let u = eigene.get(l);
	if (!u) {
		u = l.frage<{ id?: string }>({ type: 'auth/current_user' }, ms).then((x) => x?.id ?? null);
		eigene.set(l, u);
		u.catch(() => eigene.delete(l));
	}
	return u;
}

/**
 * Benutzt außer Hus niemand diesen Benutzer? Verbindet jemand Hus mit dem eigenen Konto, steht
 * jeder Handgriff in Home Assistant unter derselben Kennung. Gibt es zu ihm noch eine andere
 * Anmeldung, einen Browser oder ein Programm, weiß es niemand. Den vom Supervisor teilen sich alle Apps.
 */
async function allein(l: Leitung, ms: number): Promise<boolean> {
	if ((await zugang_herkunft()) === 'app') return false;
	const t = await l.frage<{ is_current?: boolean }[]>({ type: 'auth/refresh_tokens' }, ms).catch(() => null);
	return !!t?.length && t.every((x) => x.is_current);
}

async function umfeld(hus: string | null): Promise<Omit<Umfeld, 'allein'>> {
	const konten = await db.select({ name: benutzer.anzeigename }).from(benutzer).where(isNull(benutzer.entferntAm));
	const menschen = new Set([...namen_der_personen(), ...konten.map((k) => k.name)].flatMap((n) => [n, n.split(' ')[0]]).map((n) => n.toLowerCase()));
	const namen = new Map(alle_bereiche().map((b) => [b.id, b.name]));
	// Heißt ein Zimmer wie jemand, der hier wohnt, läse sich „Taster Ida“, als wäre es Ida gewesen.
	const raum = (id: string | null) => {
		const n = id ? namen.get(id) : undefined;
		return n && !menschen.has(n.toLowerCase()) ? n : null;
	};
	const mqtt = (name: string) => {
		const g = zigbee_geraet(name);
		return g && { ...g, raum: raum(g.raum) };
	};
	return { hus, klasse: (id) => entity_info(id).klasse, am_geraet: (id) => entity_info(id).am_geraet, raum: (id) => raum(entity_info(id).raum), mqtt, geraet: def_von, geraten: nur_angenommen, dreht_nur, dreht_auch };
}

export const was_war = (d: Def): Promise<WasWar> => gemerkt(`was_war:${d.id}`, () => lesen(d), FRIST.frisch);

async function lesen(d: Def): Promise<WasWar> {
	const l = noetig();
	const ende = Date.now() + FRIST.geduld;
	const rest = () => Math.max(1, ende - Date.now());
	// Der Kontakt an einer Tür mit Schloss steht in Hus in der Zeile des Schlosses, also auch hier.
	const tuer = d.art === 'schloss' && d.tuer ? def_von(d.tuer) : undefined;
	const teile = [d, ...(tuer?.art === 'oeffnung' ? [tuer] : [])];
	const ids = teile.map((x) => x.id);
	// Fällt in einer Gruppe eins aus, sagt nur sein eigener Verlauf, dass „zu“ nicht stimmt. Hat es keinen, war es die ganze Zeit wie jetzt.
	const glieder = new Map(teile.map((x) => [x.id, x.art === 'tor' || x.art === 'oeffnung' ? teile_von(x.id) : []]));

	const strom = strom_von(d);

	const von = Date.now() / 1000 - RUECKBLICK_S;
	const [verlauf, um] = await Promise.all([
		l.frage<Record<string, Verlaufszeile[]>>(
			{ type: 'history/history_during_period', start_time: new Date(von * 1000).toISOString(), entity_ids: [...new Set([...ids, ...[...glieder.values()].flat().map((m) => m.id), ...(strom ? [strom.entity] : [])])], minimal_response: true, no_attributes: true, significant_changes_only: false },
			rest()
		),
		eigener_benutzer(l, rest()).then(umfeld)
	]);
	const gelaufen = strom && verlauf_aus_strom(strom, verlauf[strom.entity] ?? [], Date.now() / 1000);
	if (gelaufen) verlauf[d.id] = gelaufen;
	const hier = alle_bereiche().find((b) => b.id === d.raum)?.name ?? null;
	const war = new Map(teile.map((x) => [x.id, mit_ausfaellen(verlauf[x.id] ?? [], glieder.get(x.id)!.map((m) => (verlauf[m.id]?.length ? verlauf[m.id] : [{ s: m.state, lu: von }])))]));
	const deuten = (x: Def, log: Logzeile[], u: Umfeld) => vorgaenge(x, war.get(x.id)!, log, u, hier);

	const anzahl = ANZAHL / teile.length;
	const alle = teile.map((x) => deuten(x, [], { ...um, allein: false }));
	const ab = alle.flatMap((v) => v.slice(0, anzahl)).map((v) => v.ab);
	const log = ab.length ? await l.frage<Logzeile[]>({ type: 'logbook/get_events', start_time: new Date(Math.min(...ab) - 1000).toISOString(), entity_ids: ids }, rest()) : [];
	// Nur, wenn es darauf ankommt.
	const u = { ...um, allein: !!um.hus && log.some((z) => z.context_user_id === um.hus) && (await allein(l, rest())) };
	const [eigene, an_der_tuer] = teile.map(
		(x, i): Liste => ({
			vorgaenge: deuten(x, log, u).slice(0, anzahl).map(({ ab: _, ...v }) => v),
			// Kennt Home Assistant den Zustand schon zu Beginn, weiß es noch mehr. Sonst ist hier Schluss.
			reicht: alle[i].length > anzahl ? 'anzahl' : (verlauf[x.id]?.[0]?.lu ?? Infinity) <= von + 1 ? 'rueckblick' : 'ende'
		})
	);
	return { ...eigene, ...(an_der_tuer ? { tuer: an_der_tuer } : {}) };
}
