/**
 * Was die Übersicht und jede Unterseite der Einstellungen brauchen, einmal geladen: Ein Raum
 * öffnet sich dann ohne Warten, und die Suche kennt alles. Die Aktionen stehen in +page.server.ts.
 */
import type { LayoutServerLoad } from './$types';
import { asc } from 'drizzle-orm';
import { klingel_da } from '#lib/abwesend';
import { passkey_geht } from '#lib/geraet';
import { bei_anbieter } from '#lib/server/anmeldung';
import { anmeldung_konfig } from '#lib/server/anmeldung_konfig';
import { auswahl } from '#lib/server/anpassen';
import { db } from '#lib/server/db';
import { apiSchluessel, benutzer, passkey } from '#lib/server/db/schema';
import { ablaeufe_lesen } from '#lib/server/einrichtung';
import { einladungen_offen } from '#lib/server/einladung';
import { darf_pflege } from '#lib/server/formular';
import { QUELLTEXT, VERSION } from '#lib/server/fassung';
import { ruhe_von, stumme } from '#lib/server/fertig';
import { meldende_anlaesse, meldende_heizungen, meldende_maschinen, meldende_schalter, meldet_klingel, meldet_person } from '#lib/server/haus';
import { direkte_origin_lesen, einlass_hinweis } from '#lib/server/ingress';
import { passkeys_von } from '#lib/server/passkey';
import { nur_mit_code } from '#lib/server/personen';

export const load: LayoutServerLoad = async ({ locals, depends }) => {
	depends('app:einstellungen');
	const k = anmeldung_konfig();
	const ich = locals.benutzer!;
	const ist_erwachsen = ich.rolle === 'alles';
	const [meine, personen, schluessel, programme, einladungen, was_es_gibt, ablaeufe, stumm] = await Promise.all([
		passkeys_von(ich.id, locals.herkunft!),
		db.select().from(benutzer).orderBy(asc(benutzer.angelegtAm)),
		db.select({ wer: passkey.benutzerId }).from(passkey),
		db.select({ wer: apiSchluessel.angelegtVon, name: apiSchluessel.name }).from(apiSchluessel).orderBy(asc(apiSchluessel.angelegtAm)),
		ist_erwachsen ? einladungen_offen() : [],
		ist_erwachsen ? auswahl(darf_pflege(ich)) : { tueren: [], schalter: [], ohne_art: [], bereiche: [], geraete: [] },
		ist_erwachsen ? ablaeufe_lesen() : [],
		stumme(ich.id)
	]);
	const zeile = (p: (typeof personen)[number]) => ({
		id: p.id,
		anzeigename: p.anzeigename,
		benutzername: p.benutzername,
		rolle: p.rolle,
		nur_mit_code: nur_mit_code(p),
		art: [p.passwortHash && 'Passwort', p.oidcSub && (k.oidc?.name ?? 'SSO'), p.haBenutzerId && 'Home Assistant'].filter(Boolean).join(', ') || (nur_mit_code(p) ? 'Einmalcode' : null),
		/** Ein Link zum neuen Passwort nützt nur, wenn lokale Konten an sind. */
		passwort: !!p.passwortHash && k.lokal,
		passkeys: schluessel.filter((s) => s.wer === p.id).length,
		/** Schlüssel für Programme, die mit ihr enden. */
		programme: programme.filter((s) => s.wer === p.id).map((s) => s.name)
	});
	const zeilen = personen.filter((p) => !p.entferntAm).map(zeile);
	const verbunden = bei_anbieter(ich, k.oidc);
	const link_moeglich = !locals.ingressPfad || direkte_origin_lesen() !== null;
	const klingel = ist_erwachsen ? meldet_klingel() : null;
	return {
		fassung: VERSION,
		quelltext: QUELLTEXT,
		ich: {
			id: ich.id,
			rolle: ich.rolle,
			art: zeilen.find((p) => p.id === ich.id)?.art ?? null,
			lokal: !!ich.passwortHash,
			anbieter: verbunden ? k.oidc!.name : null,
			/** Womit sich das Konto außerdem verbinden ließe. In Home Assistant nicht: Der Anbieter lässt sich dort nicht einbetten. */
			verbinden: k.oidc && !verbunden && !locals.ingressPfad ? k.oidc.name : null,
			/** In Home Assistant nur, wenn man Hus auch direkt öffnen kann. */
			passwort_moeglich: k.lokal && !ich.passwortHash && link_moeglich
		},
		im_ingress: !!locals.ingressPfad,
		passkey_geht: passkey_geht(locals.herkunft),
		/** Hat Hus eine Adresse, unter der ein Link zum Einladen auch anderswo aufgeht? In Home Assistant nur, wenn in den Optionen eine steht. */
		einlass: ist_erwachsen ? einlass_hinweis('hier') : null,
		link_moeglich,
		lokale_anzeige: ist_erwachsen && k.lokal && link_moeglich,
		/** Was sich bei dieser Person meldet, auf allen ihren Geräten: Maschinen, die Hus am Strom erkennt, und bei Erwachsenen Klingel, Kamera und was geschieht, wenn niemand da ist. */
		mitteilungen: {
			maschinen: meldende_maschinen().map((m) => ({ ...m, an: !stumm.has(m.id) })),
			ruhe: ruhe_von(ich),
			klingel: klingel && { ...klingel, an: !stumm.has('klingel'), da: klingel_da(stumm) },
			person: ist_erwachsen && meldet_person() ? { an: !stumm.has('person'), nachts: !stumm.has('person_nachts') } : null,
			stoerung: ist_erwachsen ? meldende_schalter().map((m) => ({ ...m, an: !stumm.has(m.id) })) : [],
			heizung: ist_erwachsen ? meldende_heizungen().map((m) => ({ ...m, an: !stumm.has(m.id) })) : [],
			abwesend: ist_erwachsen ? meldende_anlaesse().map((a) => ({ ...a, an: !stumm.has(a.id) })) : []
		},
		/** Alles aus Home Assistant, auch was Hus nicht zeigt. */
		...was_es_gibt,
		ablaeufe,
		passkeys: meine,
		personen: ist_erwachsen ? zeilen : [],
		/** Möchte über Home Assistant herein und war noch nie da (lib/server/ingress.ts). */
		wartend: ist_erwachsen ? personen.filter((p) => p.entferntAm && !p.zuletztGesehenAm && !nur_mit_code(p)).map(zeile) : [],
		entfernt: ist_erwachsen ? personen.filter((p) => p.entferntAm && p.zuletztGesehenAm && !nur_mit_code(p)).map(zeile) : [],
		einladungen: einladungen.map((e) => ({ id: e.id, von: e.von, rolle: e.rolle, bis: e.laeuftAbAm.toISOString() }))
	};
};
