import type { LayoutServerLoad } from './$types';
import { passkey_wort } from '#lib/geraet';
import { bild_adresse } from '#lib/server/benutzerbild';
import { db } from '#lib/server/db';
import { benutzer, benutzerBild } from '#lib/server/db/schema';
import { anzeige_lesen } from '#lib/server/anzeigen';
import { fuer_die_wand } from '#lib/server/fuer_die_wand';
import { ausgesperrt } from '#lib/server/gaeste';
import { haus, kandidaten } from '#lib/server/haus';
import { schritte_offen } from '#lib/server/schritte';
import { LEER } from '#lib/haus';
import { zuordnen } from '#lib/personen';
import { fest } from '#lib/umbruch';
import { zeitzone } from '#lib/zeit';
import { and, eq, isNull, ne } from 'drizzle-orm';

export const load: LayoutServerLoad = async ({ locals, depends, cookies, request }) => {
	depends('app:haus');
	// Seitenleiste ab 1100 px offen oder eingeklappt (+layout.svelte), vom Gerät gemerkt.
	const seitenleiste: 'auf' | 'zu' = cookies.get('hus_seitenleiste') === 'zu' ? 'zu' : 'auf';
	/** Der Pfad davor, wenn Hus in Home Assistant geöffnet ist (lib/pfad.ts). */
	const basis = locals.ingressPfad;
	/** Wie das Gerät vor der Seite Face ID nennt. Die Bausteine lesen es aus `page.data`: Ein Speicher im Modul gälte auf dem Server für alle zugleich. */
	const wort = fest(passkey_wort(request.headers.get('user-agent')));
	if (!locals.benutzer || ausgesperrt(locals.benutzer)) return { basis, benutzer: null, haus: { ...LEER, zeitzone: zeitzone() }, jetzt: Date.now(), seitenleiste, passkey_wort: wort, gesichter: {} as Record<string, string>, schritte: null };
	// Ein Bildschirm an der Wand bekommt nur, was er zeigt: keine Gesichter, keine Orte, keine Kameras.
	if (locals.benutzer.rolle === 'anzeige') {
		const { id, anzeigename, benutzername, rolle } = locals.benutzer;
		return { basis, benutzer: { bild: null, id, anzeigename, benutzername, rolle }, gesichter: {} as Record<string, string>, haus: fuer_die_wand(haus(), await anzeige_lesen(locals.benutzer)), jetzt: Date.now(), seitenleiste, passkey_wort: wort, schritte: null };
	}
	const bilder = await db
		.select({ id: benutzer.id, name: benutzer.anzeigename, geholtAm: benutzerBild.geholtAm })
		.from(benutzer)
		.leftJoin(benutzerBild, eq(benutzerBild.benutzerId, benutzer.id))
		.where(and(isNull(benutzer.entferntAm), ne(benutzer.rolle, 'anzeige')));
	const h = haus();
	const paare = zuordnen(bilder.map((b) => ({ id: b.id, namen: [b.name] })), kandidaten().filter((k) => k.art === 'person').map((k) => ({ id: k.id, namen: [k.name, k.ha_name] })));
	const selbst = paare.get(locals.benutzer.id);
	return {
		basis,
		benutzer: {
			bild: bild_adresse(locals.benutzer.id, bilder.find((b) => b.id === locals.benutzer!.id)?.geholtAm),
			id: locals.benutzer.id,
			anzeigename: locals.benutzer.anzeigename,
			benutzername: locals.benutzer.benutzername,
			rolle: locals.benutzer.rolle
		},
		/** Welche Person in Home Assistant man selbst ist. `null`: Das ist nicht eindeutig, oder Hus zeigt sie nicht. */
		selbst: selbst && h.geraete[selbst] ? selbst : null,
		/** Bilder, nach Konto und nach Person in Home Assistant, für „Wer ist da“ und die Einstellungen. */
		gesichter: Object.fromEntries(bilder.flatMap((b) => (b.geholtAm ? [b.id, paare.get(b.id) ?? ''].filter((id) => id === b.id || h.geraete[id]).map((id) => [id, bild_adresse(b.id, b.geholtAm)!]) : []))),
		haus: h,
		/** Was in einem neuen Haushalt noch zu tun ist, für die Karte auf „Jetzt“. */
		schritte: locals.benutzer.rolle === 'alles' ? await schritte_offen(locals.benutzer, { herkunft: locals.herkunft, in_ha: !!basis }) : null,
		/** Uhr des Servers, damit „seit …“ beim ersten Bild dasselbe sagt. */
		jetzt: Date.now(),
		seitenleiste,
		passkey_wort: wort
	};
};
