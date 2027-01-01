/** Die Freigabe gehört zum Konto, nie zur Adresse oder zum Browser. Sie steht nicht in der Einrichtungsdatei. */
import { SCHALTEN } from '$app/env/private';
import { eq, like } from 'drizzle-orm';
import { ANSICHTEN, NEUE_ANZEIGE, mit_personen, mit_tipp, type Anzeige } from '#lib/anzeige';
import type { Geraet } from '#lib/haus';
import { in_ruhe } from '#lib/zeit';
import { tuer_stumm, type Auftrag } from '#lib/vorab';
import { AN_DER_WAND } from '#lib/wand';
import { db } from './db';
import { benutzer, einstellung, type Benutzer } from './db/schema';
import { einstellung_lesen } from './einstellung';
import { EingabeFehler } from './fehler';
import { kennung } from './formular';
import { beim_einstellen, einzelgeraet, haus, unterwegs_eingetragen } from './haus';
import { stroeme_der_person_schliessen } from './live';
import { beide_sperren } from './personen';
import { als_maschine, etagen_der_wand } from './fuer_die_wand';

const liste = (x: unknown): x is string[] => Array.isArray(x) && x.length <= 500 && x.every((v) => typeof v === 'string' && v && v.length <= 255) && new Set(x).size === x.length;
const stunde = (x: number) => Number.isInteger(x) && x >= 0 && x < 24;

function deuten(roh: string): Anzeige | null {
	let a: Anzeige;
	try {
		a = JSON.parse(roh);
	} catch {
		return null;
	}
	if (!a || typeof a.ansicht !== 'string' || !Object.hasOwn(ANSICHTEN, a.ansicht) || typeof a.etage !== 'string' || typeof a.klima !== 'string') return null;
	if (a.nacht !== null && (!a.nacht || !stunde(a.nacht.von) || !stunde(a.nacht.bis) || a.nacht.von === a.nacht.bis)) return null;
	if (![a.auto, a.strom, a.muell].every((v) => typeof v === 'boolean')) return null;
	if (!liste(a.bedienen) || !liste(a.personen) || (a.maschinen !== null && !liste(a.maschinen))) return null;
	const { ansicht, etage, klima, auto, strom, muell, maschinen, bedienen, personen, nacht } = a;
	return { ansicht, etage, klima, auto, strom, muell, maschinen, bedienen, personen, nacht: nacht && { von: nacht.von, bis: nacht.bis } };
}

/** Nur ein Bildschirm ohne Eintrag bekommt wie bisher die gemeinsame Auswahl. Bei unlesbaren Daten keine Freigaben. */
const lesen = (wert: string | null) => (wert === null ? null : (deuten(wert) ?? NEUE_ANZEIGE));
export const anzeige_lesen = async (b: Benutzer) => (b.rolle === 'anzeige' ? lesen(await einstellung_lesen(`anzeige:${b.id}`)) : null);

/** Während Home Assistant antwortet, kann jemand die Freigabe am Handy zurücknehmen. */
export async function gilt_noch(b: Benutzer, vorher: Anzeige | null) {
	return b.rolle !== 'anzeige' || JSON.stringify(vorher) === JSON.stringify(await anzeige_lesen(b));
}

function bedienbar(g: Geraet) {
	return (
		SCHALTEN && !haus().nur_lesen &&
		!!g.raum &&
		!g.freigabe &&
		einzelgeraet(g.id) &&
		((g.art === 'licht' && g.id.startsWith('light.') && g.symbol !== 'mond') || (g.art === 'rollladen' && g.id.startsWith('cover.') && !g.nur_lamellen))
	);
}

const maschinen = (h: ReturnType<typeof haus>) =>
	Object.values(h.geraete)
		.map(als_maschine)
		.filter((g) => g.art === 'maschine' && !g.leise && AN_DER_WAND.includes(g.symbol))
		.map(({ id, lang }) => ({ id, name: lang }));

export async function anzeigen_lesen() {
	const zeilen = await db.select().from(einstellung).where(like(einstellung.schluessel, 'anzeige:%'));
	return {
		anzeigen: Object.fromEntries(zeilen.map((z) => [z.schluessel.slice(8), lesen(z.wert)!])),
		bedienbar: Object.values(haus().geraete)
			.filter(bedienbar)
			.map((g) => g.id),
		maschinen: maschinen(haus()),
		etagen: etagen_der_wand(haus())
	};
}

function pruefen(a: Anzeige, alt: Anzeige | null) {
	const h = haus();
	if (a.etage && a.etage !== alt?.etage && !etagen_der_wand(h).some((e) => e.id === a.etage)) throw new EingabeFehler('Wähle die Etage noch einmal.');
	if (a.klima && a.klima !== alt?.klima && !h.raeume.some((r) => r.id === a.klima)) throw new EingabeFehler('Wähle den Raum für die Temperatur noch einmal.');
	if (a.personen.some((id) => !mit_personen(a.ansicht) || !unterwegs_eingetragen().plan?.personen.some((p) => p.entity === id)))
		throw new EingabeFehler('Die Auswahl unter „Unterwegs“ hat sich geändert. Öffne den Bildschirm erneut.');
	if (a.maschinen?.some((id) => !alt?.maschinen?.includes(id) && !maschinen(h).some((m) => m.id === id))) throw new EingabeFehler('Wähle die Maschinen noch einmal.');
	if (a.bedienen.some((id) => !darf(a, h.geraete[id]))) throw new EingabeFehler('Die Geräte haben sich geändert. Wähle die Lampen und Rollläden noch einmal.');
}

export const anzeige_sichern = (form: FormData, wer: string) =>
	beim_einstellen(async () => {
		const id = kennung(form);
		const schluessel = `anzeige:${id}`;
		const name = String(form.get('name') ?? '').trim();
		if (!name || name.length > 60 || /[\u0000-\u001f]/.test(name)) throw new EingabeFehler('Gib dem Bildschirm einen Namen mit höchstens 60 Zeichen.');
		const neu = deuten(String(form.get('anzeige')));
		if (!neu) throw new EingabeFehler('Prüfe die Auswahl und die Uhrzeiten für die Nacht.');
		await db.transaction(async (tx) => {
			const b = await beide_sperren(tx, id, wer);
			if (b.entferntAm || b.rolle !== 'anzeige') throw new EingabeFehler('Dieser Bildschirm gehört nicht zum Haushalt.', 403);
			const [z] = await tx.select().from(einstellung).where(eq(einstellung.schluessel, schluessel));
			const alt = lesen(z?.wert ?? null);
			if (form.get('vorher') !== JSON.stringify([b.anzeigename, alt])) throw new EingabeFehler('Der Bildschirm hat sich inzwischen geändert. Öffne ihn noch einmal.', 409);
			pruefen(neu, alt);
			await tx.update(benutzer).set({ anzeigename: name }).where(eq(benutzer.id, id));
			const wert = JSON.stringify(neu);
			await tx.insert(einstellung).values({ schluessel, wert }).onConflictDoUpdate({ target: einstellung.schluessel, set: { wert } });
		});
		stroeme_der_person_schliessen(id);
		return { ok: true };
	});

function darf(a: Anzeige, g: Geraet | undefined) {
	if (!g || !mit_tipp(a.ansicht) || !a.etage || !bedienbar(g)) return false;
	return haus().raeume.some((r) => r.id === g.raum && r.etage === a.etage) && etagen_der_wand(haus()).some((e) => e.id === a.etage);
}

const gesperrt = (): never => {
	throw new EingabeFehler('Das ist für diesen Bildschirm nicht freigegeben.', 403);
};

/** Aus einem Tipp wird genau ein Auftrag an die gewählten Einzelgeräte. Auch bei einer geänderten Gruppe oder einem Gerätewechsel frisch prüfen. */
export function anzeige_auftrag(a: Anzeige | null, tipp: Auftrag, jetzt: Date): Auftrag {
	if (!a || !mit_tipp(a.ansicht) || !a.bedienen.length) return gesperrt();
	const h = haus();
	if (h.leitung !== 'ja') throw new EingabeFehler('Die Verbindung zu Home Assistant fehlt.', 503);
	if (tipp.was !== 'stopp' && in_ruhe(a.nacht, jetzt)) return gesperrt();
	const ziel = (id: string, art: 'licht' | 'rollladen') => {
		const g = h.geraete[id];
		if (!a.bedienen.includes(id) || g?.art !== art || !darf(a, g)) return gesperrt();
		if (g.weg && tipp.was !== 'stopp') throw new EingabeFehler('Ein Gerät meldet sich nicht. Versuche es später erneut.');
		return g;
	};
	const { id, was, wert, ziele } = tipp;
	if (tipp.werte || tipp.text !== undefined) return gesperrt();
	if (id.startsWith('ecke:') && ziele?.length && (was === 'an' || was === 'aus' || (a.ansicht === 'wohnen' && was === 'hell' && (wert === 30 || wert === 100)))) {
		const lampen = ziele.map((ziel_id) => ziel(ziel_id, 'licht'));
		if (lampen.some((g) => id !== `ecke:${g.raum}/Licht` || (was === 'hell' && !g.dimmbar))) return gesperrt();
		return { id, was, ziele, ...(was === 'hell' && { wert }) };
	}
	if (!ziele && (was === 'stopp' || (was === 'pos' && (wert === 0 || wert === 100)))) {
		const g = ziel(id, 'rollladen');
		if (was === 'pos' && wert === 0 && tuer_stumm(g)) throw new EingabeFehler('Der Türkontakt meldet sich nicht. Der Rollladen bleibt oben.');
		return { id, was, ...(was === 'pos' && { wert }) };
	}
	return gesperrt();
}
