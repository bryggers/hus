import type { RequestHandler } from './$types';
import { als_antwort } from '#lib/server/fehler';
import { freigabe_beginnen } from '#lib/server/passkey';
import { person } from '#lib/server/protokoll';
import { ablauf_starten, auftrag_lesen, schalten } from '#lib/server/schalten';
import { AUFTRAG_KOPF, zettel_lesen } from '#lib/reihenfolge';

/**
 * Alles, was die Oberfläche am Haus ändert. `{ id, was, wert?, text? }` schaltet, `{ ablauf }`
 * startet einen Ablauf. Öffnet es womöglich Schloss oder Tor, kommt zuerst eine
 * Aufgabe für Face ID zurück (`freigabe`), und dieselbe Anfrage geht mit
 * `beweis` noch einmal. Wer sie wann gab, steht im Kopf (lib/reihenfolge.ts): Kommt sie
 * zu spät an, bewegt sie nichts mehr. Programme schalten über `/api/v1/schalten`.
 */
export const POST: RequestHandler = als_antwort(async ({ request, locals }) => {
	const b = locals.benutzer!;
	const herkunft = locals.herkunft!;
	const a = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown> & { beweis?: never };
	const beweis = a.beweis ? { antwort: a.beweis, herkunft } : undefined;
	const zettel = zettel_lesen(request.headers.get(AUFTRAG_KOPF));
	if (typeof a.ablauf === 'string') {
		const r = await ablauf_starten(a.ablauf, person(b), b, beweis, zettel);
		return r.freigabe ? { freigabe: await freigabe_beginnen(b, `ablauf:${a.ablauf}`, herkunft) } : { ok: true };
	}
	const auftrag = auftrag_lesen(a);
	const r = await schalten(b, auftrag, beweis, zettel);
	if (r.freigabe) return { freigabe: await freigabe_beginnen(b, `${auftrag.was}:${auftrag.id}`, herkunft) };
	return { ok: true, ...r };
});
