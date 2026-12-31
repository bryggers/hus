/** Das Haus für Programme: was offen ist, was brennt, was sich nicht meldet (`GET /api/v1/haus`, docs/api.md). Rein und getestet. */
import { hat_regel } from '#lib/durchgang';
import { lichter_an, nach_aussen, offene, von_art, type Geraet, type Haus } from '#lib/haus';
import { abgeschlossen, tuer_auf, tuer_unklar } from '#lib/riegel';

const STAND = { ja: 'verbunden', startet: 'startet', getrennt: 'getrennt', aus: 'aus' } as const;

/**
 * Ist alles zu? Nur, wenn sich auch alle melden: Ein Fenster, von dem niemand
 * etwas weiß, ist nicht zu, sondern unbekannt. Genauso ein Tor, dessen Stand Home
 * Assistant nur annimmt.
 */
function alles_zu(h: Haus): boolean | null {
	if (h.leitung !== 'ja') return null;
	if (offene(h).length) return false;
	const aussen = nach_aussen(h);
	return aussen.length && aussen.every((g) => !g.weg && g.stand === 'zu') ? true : null;
}

function alles_abgeschlossen(h: Haus): boolean | null {
	if (h.leitung !== 'ja') return null;
	const l = von_art(h, 'schloss');
	if (l.some((g) => !g.weg && (g.zu === false || tuer_auf(g)))) return false;
	return l.length && l.every((g) => !g.weg && abgeschlossen(g)) ? true : null;
}

/** Geräte, die sich nicht melden. Eine Person, deren Ort niemand kennt, ist keins, ein Mähroboter ist den ganzen Winter aus, und ein Fernseher, der kein Apple TV ist, oft jede Nacht. Von Meldern spricht Hus nur, wenn einer anschlägt. */
export const stumme = (h: Haus): Geraet[] => Object.values(h.geraete).filter((g) => (g.weg || g.antrieb_weg) && !g.ohne_fernbedienung && !['person', 'maeher', 'melder'].includes(g.art));

export function haus_json(h: Haus, jetzt_s = Date.now() / 1000) {
	const raum = (g: Geraet) => h.raeume.find((r) => r.id === g.raum)?.name ?? null;
	const seit = (g: Geraet) => (g.seit ? new Date(g.seit * 1000).toISOString() : null);
	const art = (g: Geraet) => g.form ?? (g.art === 'oeffnung' ? 'fenster' : g.art);
	const maschinen = von_art(h, 'maschine').flatMap((g) => {
		if (!hat_regel(g.symbol)) return [];
		const laeuft = h.leitung === 'ja' && !g.weg && (g.an || !g.text) ? g.an ?? null : null;
		const ende = laeuft && (g.fertig_um ?? g.fertig_etwa);
		const fertig_um = ende && ende > jetzt_s && ende <= 8.64e12 ? new Date(ende * 1000).toISOString() : null;
		return [{ id: g.id, name: g.lang, art: g.symbol, raum: raum(g), laeuft, fertig_um, ungefaehr: !!fertig_um && !g.fertig_um }];
	});
	const auf = offene(h);
	const lichter = lichter_an(h);
	// Auch die Tür an einem Schloss, die sonst nirgends steht: Ohne sie wäre `alles_zu` null, und niemand sähe, warum.
	const stumm = [...stumme(h), ...nach_aussen(h).filter((g) => g.weg && !Object.hasOwn(h.geraete, g.id))];
	const kurz = (g: Geraet) => ({ id: g.id, name: g.lang, art: art(g), innen: !!g.innen, raum: raum(g) });
	return {
		stand: STAND[h.leitung],
		alles_zu: alles_zu(h),
		abgeschlossen: alles_abgeschlossen(h),
		offen: auf.map((g) => ({ id: g.id, name: g.lang, art: art(g), stand: g.stand, raum: raum(g), seit: seit(g) })),
		schloesser: von_art(h, 'schloss').map((g) => ({ id: g.id, name: g.lang, stand: g.weg || g.zu === null || g.zu === undefined ? null : g.zu ? 'zu' : 'offen', tuer: tuer_unklar(g) ? null : (g.kontakt?.stand ?? null), raum: raum(g), seit: seit(g) })),
		lichter: lichter.map((g) => ({ id: g.id, name: g.lang, raum: raum(g) })),
		maschinen,
		stumm: stumm.map(kurz),
		/** Ohne verlässliche Rückmeldung, etwa bei einem fehlenden Torkontakt. */
		ungewiss: von_art(h, 'tor', 'schloss').filter((g) => g.vermutet && !g.weg).map(kurz),
		zahlen: {
			raeume: h.raeume.length,
			geraete: Object.keys(h.geraete).length,
			offen: auf.length,
			gekippt: auf.filter((g) => g.stand === 'gekippt').length,
			lichter_an: lichter.length,
			stumm: stumm.length
		}
	};
}
