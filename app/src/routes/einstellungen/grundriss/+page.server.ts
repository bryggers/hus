import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import type { Plan } from '#lib/umraeumen';
import { EingabeFehler, als_aktion } from '#lib/server/fehler';
import { erwachsen } from '#lib/server/formular';
import { etage_setzen, raum_auf_etage, zimmerart_setzen } from '#lib/server/grundriss_anpassen';
import { alle_etagen, haus } from '#lib/server/haus';

export const load: PageServerLoad = ({ locals }) => {
	if (locals.benutzer!.rolle !== 'alles') redirect(303, '/einstellungen');
	return { alle_etagen: alle_etagen() };
};

function lesen(roh: FormDataEntryValue | null): unknown {
	try {
		return JSON.parse(String(roh ?? 'null'));
	} catch {
		throw new EingabeFehler('Das versteht Hus nicht.');
	}
}

type Roh = Record<string, unknown>;
const ist_objekt = (w: unknown): w is Roh => !!w && typeof w === 'object' && !Array.isArray(w);
const ist_plan = (w: unknown) => ist_objekt(w) && ist_objekt(w.raeume);
/** In Zeilen steht ein Plan nur in der Datei. Hierher kommt er, wenn jemand die erste Änderung daran zurücknimmt. */
const war_plan = (w: unknown) => w === null || ist_plan(w) || (ist_objekt(w) && Array.isArray(w.zeilen) && w.zeilen.every((z) => typeof z === 'string'));

export const actions: Actions = {
	/** Nach `bau` weiß die Seite, ab wann das Haus, das über die Leitung kommt, die Änderung kennt. */
	setzen: als_aktion(async (e) => {
		erwachsen(e);
		const d = await e.request.formData();
		const [plan, zurueck] = [lesen(d.get('plan')), d.has('zurueck')];
		if (plan !== null && !(zurueck ? war_plan(plan) : ist_plan(plan))) throw new EingabeFehler('Das versteht Hus nicht.');
		return { ok: true, plan: await etage_setzen(String(d.get('etage') ?? ''), plan as Plan | null, lesen(d.get('davor')), zurueck), bau: haus().bau };
	}),
	art: als_aktion(async (e) => {
		erwachsen(e);
		const d = await e.request.formData();
		await zimmerart_setzen(String(d.get('raum') ?? ''), String(d.get('art') ?? '') || null);
		return { ok: true };
	}),
	/** `plaene` und `davor`: Wer einen Umzug zurücknimmt, will auch die beiden Etagen wieder, wie sie waren. */
	etage: als_aktion(async (e) => {
		erwachsen(e);
		const d = await e.request.formData();
		const [plaene, davor] = [lesen(d.get('plaene')) ?? {}, lesen(d.get('davor')) ?? {}];
		if (!ist_objekt(plaene) || !ist_objekt(davor) || !Object.values(plaene).every(war_plan)) throw new EingabeFehler('Das versteht Hus nicht.');
		return { ok: true, plaene: await raum_auf_etage(String(d.get('raum') ?? ''), String(d.get('etage') ?? '') || null, plaene as Record<string, Plan | null>, davor), bau: haus().bau };
	})
};
