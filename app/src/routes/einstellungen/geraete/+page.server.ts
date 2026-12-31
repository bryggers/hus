import { redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import type { RequestEvent } from '@sveltejs/kit';
import { zu_gross } from '#lib/geladen';
import { apps_waehlen, geraet_anpassen, raum_anpassen } from '#lib/server/anpassen';
import { bestaetigen } from '#lib/server/bestaetigen';
import { einrichtung_ansehen, einrichtung_laden, einrichtung_zuruecknehmen } from '#lib/server/einrichtung';
import { EingabeFehler, als_aktion, mit_wort_des_geraets } from '#lib/server/fehler';
import { licht_anpassen, ordnen } from '#lib/server/raum_einrichten';
import { maschine_anlegen } from '#lib/server/maschine_anlegen';
import { erwachsen, pfleger, text_feld } from '#lib/server/formular';
import { ist_antriebsart } from '#lib/server/ha/erkennen';
import { gibt_es_dort, nummer_in_pleje } from '#lib/server/pflege';

/** Die eine lange Liste gibt es seit 2026-12-25 nicht mehr: Geräte stehen in ihrem Raum und in der Suche. Die Aktionen sind hier geblieben, und wer die alte Adresse gespeichert hat, kommt an. */
export const load: PageServerLoad = () => redirect(303, '/einstellungen');

async function formular(e: RequestEvent) {
	erwachsen(e);
	const form = await e.request.formData();
	const ja = (n: string) => (form.has(n) ? form.get(n) === 'an' : undefined);
	// So lang, wie die Datei es auch nimmt: Sonst ließe sich, was hier steht, nicht wieder laden.
	const wort = (n: string, max: number) => (form.has(n) ? text_feld(form, n, max) : undefined);
	return { id: String(form.get('id') ?? ''), ja, wort, form };
}

/** `undefined`: fehlt, ist zu lang oder kein JSON. */
function lesbar(feld: FormDataEntryValue | null, max = 5000): unknown {
	try {
		return typeof feld === 'string' && feld.length < max ? JSON.parse(feld) : undefined;
	} catch {
		return undefined;
	}
}

/** Eine Datei aus „Einrichtung sichern“, oder eine, die jemand geschrieben hat. */
async function datei_feld(form: FormData): Promise<string> {
	const datei = form.get('datei');
	if (!(datei instanceof File)) throw new EingabeFehler('Bitte eine Datei wählen, die Hus gesichert hat.');
	const fehler = zu_gross(datei.size);
	if (fehler) throw new EingabeFehler(fehler);
	return datei.text();
}

export const actions: Actions = {
	/** Was sich mit einer Datei ändern würde. Das ändert nichts, also fragt hier auch niemand nach. */
	ansehen: als_aktion(async (e) => {
		erwachsen(e);
		return mit_wort_des_geraets(await einrichtung_ansehen(await datei_feld(await e.request.formData())), e);
	}),
	laden: als_aktion(async (e) => {
		const ich = erwachsen(e);
		const form = await e.request.formData();
		const datei = await datei_feld(form);
		// In der Datei kann alles stehen, was hier einzeln nachfragt.
		await bestaetigen(e, form, 'einrichtung', { kuerzlich: true });
		return einrichtung_laden(datei, ich.id);
	}),
	/** Auch der Stand von vorher kann weniger schützen als der geladene. */
	zuruecknehmen: als_aktion(async (e) => {
		const ich = erwachsen(e);
		const form = await e.request.formData();
		await bestaetigen(e, form, 'einrichtung', { kuerzlich: true });
		return einrichtung_zuruecknehmen(String(form.get('nr') ?? ''), ich.id);
	}),
	geraet: als_aktion(async (e) => {
		const f = await formular(e);
		// Leer heißt „keine“, und dann fragt Hus auf der Seite des Geräts auch nicht mehr.
		const gewaehlt = f.form.get('pflege');
		if (gewaehlt !== null) pfleger(e);
		const pflege = gewaehlt === null ? undefined : gewaehlt === '' ? false : nummer_in_pleje(String(gewaehlt));
		if (pflege) await gibt_es_dort(pflege);
		const platz = lesbar(f.form.get('platz'));
		if (f.form.has('platz') && platz === undefined) throw new EingabeFehler('Dieser Platz im Grundriss ist ungültig.');
		const radius = f.form.has('radius') ? Number(f.form.get('radius')) : undefined;
		const meldetage = f.form.has('meldetage') ? Number(f.form.get('meldetage') || NaN) : undefined;
		const ist = f.form.get('ist') ?? undefined;
		if (ist !== undefined && !ist_antriebsart(ist)) throw new EingabeFehler('Das versteht Hus nicht.');
		await geraet_anpassen(f.id, { symbol: f.wort('symbol', 60), platz, radius, pflege, ist, meldetage, sichtbar: f.ja('sichtbar'), name: f.wort('name', 60), raum: f.wort('raum', 80), tuer: f.wort('tuer', 255), torkontakt: f.wort('torkontakt', 255), behang: f.wort('behang', 20), schalter: f.wort('schalter', 255), innen: f.ja('innen'), nur_weg: f.ja('nur_weg'), freigabe: f.ja('freigabe') }, () => bestaetigen(e, f.form, `geraet:${f.id}`, { kuerzlich: true }));
		return { ok: true };
	}),
	/** Aus „Maschine hinzufügen“ (components/MaschineBlatt.svelte). */
	maschine: als_aktion(async (e) => {
		const f = await formular(e);
		await maschine_anlegen({ id: f.id, sorte: String(f.form.get('sorte') ?? ''), name: f.wort('name', 60) ?? null, raum: f.wort('raum', 80) ?? null });
		return { ok: true };
	}),
	/** Aus der Fernbedienung (components/AppBlatt.svelte). */
	apps: als_aktion(async (e) => {
		erwachsen(e);
		const form = await e.request.formData();
		return { ok: true, ...(await apps_waehlen(lesbar(form.get('wahl')), lesbar(form.get('vorher')))) };
	}),
	licht: als_aktion(async (e) => {
		const { id, form } = await formular(e);
		await licht_anpassen(id, lesbar(form.get('vorher'), 500_000), lesbar(form.get('plan'), 500_000));
		return { ok: true };
	}),
	ordnen: als_aktion(async (e) => {
		const { id, form } = await formular(e);
		await ordnen(id, form.get('gruppe'), lesbar(form.get('vorher'), 500_000), lesbar(form.get('neu'), 500_000));
		return { ok: true };
	}),
	raum: als_aktion(async (e) => {
		const f = await formular(e);
		await raum_anpassen(f.id, { sichtbar: f.ja('sichtbar'), name: f.wort('name', 60), gross: f.ja('gross'), temperatur: f.wort('temperatur', 255), feuchte: f.wort('feuchte', 255) }, () => bestaetigen(e, f.form, `raum:${f.id}`, { kuerzlich: true }));
		return { ok: true };
	})
};
