import type { RequestHandler } from './$types';
import { antworten, koerper } from '#lib/server/api_v1';
import { EingabeFehler } from '#lib/server/fehler';
import { annehmen, eigener_zugang, modus_melden, nachsehen, zugang_herkunft, zugang_lesen } from '#lib/server/ha/zugang';
import { haus, verbinden } from '#lib/server/haus';
import { instanz_info } from '#lib/server/instanz';

const text = (w: unknown) => (typeof w === 'string' ? w.trim() || null : null);

export const GET: RequestHandler = antworten(async ({ locals }) => {
	const [z, herkunft] = [await zugang_lesen(), await zugang_herkunft()];
	// Steht die Leitung gerade nicht, kann sie auch nur eben neu aufgehen: dann nachfragen.
	const steht = haus().leitung === 'ja' || haus().leitung === 'startet' || (z !== null && (await nachsehen(z)).stand === 'verbunden');
	return { home_assistant: { stand: !z ? 'aus' : steht ? 'verbunden' : 'fehler', url: z?.url ?? null, fest: herkunft === 'app', ...(herkunft === 'integration' && await eigener_zugang(locals.schluessel!.id) && { eigener_zugang: true, nur_lesen: z?.nurLesen === true }) } };
});

/** Die Integration in Home Assistant gibt Hus einen Zugang, damit niemand einen Token kopieren muss. */
export const POST: RequestHandler = antworten(async ({ request, locals }) => {
	const d = await koerper(request);
	if (d.app !== 'home_assistant') throw new EingabeFehler('„app“ kennt nur home_assistant.');
	if ('nur_lesen' in d && typeof d.nur_lesen !== 'boolean') throw new EingabeFehler('„nur_lesen“ muss true oder false sein.');
	if (typeof d.nur_lesen === 'boolean' && !('url' in d) && !('schluessel' in d)) {
		await modus_melden(locals.schluessel!.id, d.nur_lesen);
	} else {
		await annehmen({ url: text(d.url), schluessel: text(d.schluessel), ersetzen: d.ersetzen === true, nurLesen: d.nur_lesen === true }, locals.schluessel!.id);
	}
	console.log(`Hus: „${locals.schluessel?.name}“ hat Home Assistant verbunden.`);
	await verbinden();
	const { app, instanz_id, version, link, ha_pfad } = await instanz_info();
	return { app, instanz_id, version, link, ha_pfad };
});
