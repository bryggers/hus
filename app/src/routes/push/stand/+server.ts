import { VAPID_PUBLIC_KEY } from '$app/env/private';
import type { RequestHandler } from './$types';
import { als_antwort } from '#lib/server/fehler';
import { push_bereit } from '#lib/server/push';
import { eingang, empfaenger, endpunkt_lesen, wiedererkennen } from '#lib/server/push_geraet';

/**
 * Was auf diesem Gerät gilt. Der Browser allein weiß es nicht: Hat ihn der
 * Push-Dienst abgemeldet, hält er sich weiter für angemeldet, und es käme nie etwas
 * an. `endpunkt` fehlt, wenn er selbst keine Anmeldung hat.
 */
export const POST: RequestHandler = als_antwort(async (e) => {
	empfaenger(e);
	const { endpunkt } = await eingang(e.request);
	const g = endpunkt ? await wiedererkennen(e, endpunkt_lesen(endpunkt)) : null;
	return { schluessel: push_bereit() ? VAPID_PUBLIC_KEY! : null, bekannt: !!g, gescheitert: !!g?.letzterFehler };
});
