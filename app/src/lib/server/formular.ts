/** Felder aus Formular-Aktionen lesen, und wer sie abschicken darf. */
import type { RequestEvent } from '@sveltejs/kit';
import { ist_uuid } from '#lib/uuid';
import { anmeldung_konfig, issuer_glatt } from './anmeldung_konfig';
import type { Benutzer } from './db/schema';
import { EingabeFehler } from './fehler';

/** Ohne Nullzeichen: Das nimmt Postgres nicht. */
export function text_feld(form: FormData, name: string, max = 2000): string | null {
	const roh = String(form.get(name) ?? '').replaceAll('\0', '').trim();
	return roh ? roh.slice(0, max) : null;
}

/** „a, b“ oder eine Zeile je Eintrag. */
export const liste_feld = (form: FormData, name: string): string[] => [...new Set((text_feld(form, name) ?? '').split(/[,\n]/).map((t) => t.trim()).filter(Boolean))].slice(0, 50);

/** Was den Haushalt betrifft, ändern nur Erwachsene. */
export function erwachsen({ locals }: Pick<RequestEvent, 'locals'>): Benutzer {
	if (locals.benutzer?.rolle !== 'alles') throw new EingabeFehler('Das dürfen nur die Erwachsenen.', 403);
	return locals.benutzer;
}

/**
 * Wer die Pflege aus Pleje sieht und abhakt: alle Erwachsenen. Mit OIDC_GRUPPEN_PFLEGE nur, wer beim Anbieter in einer dieser Gruppen ist.
 * Eine Gruppe gilt nur bei dem, der sie nennt: Wer ohne ihn angemeldet ist, gehört zu keiner.
 */
export function darf_pflege(b: Benutzer): boolean {
	if (b.rolle !== 'alles') return false;
	const k = anmeldung_konfig().oidc;
	if (!k?.gruppen_pflege.length) return true;
	return b.oidcIssuer === issuer_glatt(k.issuer) && k.gruppen_pflege.some((g) => b.gruppen?.includes(g));
}
/** Für alles, was mit der Pflege zu tun hat, auch in den Einstellungen. */
export function pfleger(e: Pick<RequestEvent, 'locals'>): Benutzer {
	const b = erwachsen(e);
	if (!darf_pflege(b)) throw new EingabeFehler('Die Pflege ist für dich nicht freigegeben.', 403);
	return b;
}

export function kennung(form: FormData): string {
	const id = String(form.get('id') ?? '');
	if (!ist_uuid(id)) throw new EingabeFehler('Das gibt es nicht mehr.', 404);
	return id;
}
