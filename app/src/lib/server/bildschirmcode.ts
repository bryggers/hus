/** Ein Bildschirm zeigt eine kurze Nummer. Die Sitzung bekommt nur der Browser mit dem dazugehörenden Cookie. */
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { and, eq, isNull } from 'drizzle-orm';
import type { RequestEvent } from '@sveltejs/kit';
import { anzeige_zuruecksetzen } from './einstellung';
import { absender, adresse_von } from './absender';
import { cookie_optionen, sitzung_anlegen, sitzungs_cookie_setzen, sitzungs_hash } from './auth';
import { db } from './db';
import { benutzer } from './db/schema';
import { EingabeFehler } from './fehler';
import { als_erwachsene } from './personen';

const FRIST = 5 * 60_000;
const ABHOLEN = 60_000;
type Verbindung = { code: string; von: string; bis: number; ursprung: string; in_arbeit?: boolean; bildschirm?: string };
const offen = new Map<string, Verbindung>();
const fehler = new Map<string, { zahl: number; bis: number }>();

function aufraeumen() {
	const jetzt = Date.now();
	for (const [k, v] of offen) if (v.bis <= jetzt && !v.in_arbeit) offen.delete(k);
	for (const [k, f] of fehler) if (f.bis <= jetzt) fehler.delete(k);
}

function neuer_code(von: string, ursprung: string): Verbindung {
	const alle = [...offen.values()];
	if (alle.length >= 128 || alle.filter((v) => v.von === von).length >= 8) {
		throw new EingabeFehler('Zu viele Bildschirme warten auf einen Code. Versuche es in fünf Minuten erneut.', 429);
	}
	let code: string;
	do {
		code = randomInt(100_000_000).toString().padStart(8, '0');
	} while (alle.some((v) => v.code === code));
	return { code, von, ursprung, bis: Date.now() + FRIST };
}

/** Beim Neuladen bleibt die Nummer gleich. Nach Bestätigung bleibt eine Minute zum Abholen. */
export async function bildschirmcode(e: RequestEvent, anfangen: boolean) {
	aufraeumen();
	const { url, cookies } = e;
	const name = url.protocol === 'https:' ? '__Host-hus_bildschirm' : 'hus_bildschirm';
	const browser = cookies.get(name);
	const hash = browser ? sitzungs_hash(browser) : '';
	const v = offen.get(hash);
	if (!v || v.ursprung !== url.origin) {
		if (!anfangen) throw new EingabeFehler(browser ? 'Der Code gilt nicht mehr. Lass dir einen neuen anzeigen.' : 'Hus braucht Cookies für die Verbindung. Erlaube sie und lass dir einen neuen Code anzeigen.', 410);
		const neu = neuer_code(absender(adresse_von(e)), url.origin);
		const id = randomBytes(32).toString('base64url');
		offen.set(sitzungs_hash(id), neu);
		cookies.set(name, id, { ...cookie_optionen(url, (FRIST + ABHOLEN) / 1000), sameSite: 'strict' });
		return { code: neu.code };
	}
	const id = v.bildschirm;
	if (!id) return { code: v.code };
	// Vor dem ersten Warten einlösen. Zwei offene Tabs dürfen keine zwei Sitzungen anlegen.
	offen.delete(hash);
	const sitzung = await db.transaction(async (tx) => {
		const [da] = await tx.select({ id: benutzer.id }).from(benutzer)
			.where(and(eq(benutzer.id, id), eq(benutzer.rolle, 'anzeige'), isNull(benutzer.entferntAm))).for('update');
		if (!da) throw new EingabeFehler('Der Bildschirm wurde entfernt. Verbinde ihn erneut.', 410);
		return sitzung_anlegen(id, null, null, tx);
	});
	cookies.delete(name, { path: '/', secure: url.protocol === 'https:' });
	sitzungs_cookie_setzen(cookies, url, sitzung.id);
	return { verbunden: true };
}

export async function bildschirm_verbinden(von: string, ursprung: string, code: string, name: string) {
	aufraeumen();
	const f = fehler.get(von) ?? { zahl: 0, bis: Date.now() + FRIST };
	if (f.zahl >= 5) throw new EingabeFehler('Zu oft einen falschen Code eingegeben. Versuche es in fünf Minuten mit einem neuen Code.', 429);
	const v = [...offen.values()].find((x) => x.code === code && x.ursprung === ursprung);
	if (!v || v.in_arbeit || v.bildschirm) {
		fehler.set(von, { ...f, zahl: f.zahl + 1 });
		throw new EingabeFehler('Der Code stimmt nicht oder gilt nicht mehr. Sieh auf dem Bildschirm nach.');
	}
	v.in_arbeit = true;
	try {
		const id = await als_erwachsene(von, async (tx) => {
			if (v.bis <= Date.now()) throw new EingabeFehler('Der Code ist abgelaufen. Lass dir am Bildschirm einen neuen anzeigen.');
			const [b] = await tx.insert(benutzer).values({
				benutzername: 'wand-' + randomUUID(), anzeigename: name, rolle: 'anzeige', zuletztGesehenAm: new Date()
			}).returning({ id: benutzer.id });
			await anzeige_zuruecksetzen(tx, b.id);
			return b.id;
		});
		v.bildschirm = id;
		v.bis = Date.now() + ABHOLEN;
		fehler.delete(von);
		return { id };
	} finally {
		v.in_arbeit = false;
	}
}
