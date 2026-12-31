/** Der Entwurf enthält nur eigene Zuordnungen. Unbenannte Lampen im Zimmer folgen weiter der Reihenfolge der Geräte. */
import type { RaumlichtPlan, ReglerPlan } from './raumlicht';

export type Lichtentwurf = Required<RaumlichtPlan>;
export const entwurf = (p: RaumlichtPlan): Lichtentwurf => ({
	ecken: p.ecken ?? [], regler: p.regler ?? [], ohne: p.ohne ?? [], nebenan: p.nebenan ?? []
});
export const lampen_im_plan = (p: RaumlichtPlan) => [
	...(p.ohne ?? []),
	...(p.regler ?? []).flatMap((r) => r.lampen),
	...(p.ecken ?? []).flatMap((e) => e.regler.flatMap((r) => r.lampen))
];

export const einzelne = (p: Lichtentwurf, hier: string[]) => {
	const belegt = new Set(lampen_im_plan(p));
	return hier.filter((id) => !belegt.has(id)).map((id): ReglerPlan => ({ lampen: [id] }));
};

export const frei = (r: ReglerPlan) => r.lampen.length === 1 && !r.name && !r.schalter;

/** Beim Entfernen einer Ecke bleiben gemeinsame Regler und Schalter erhalten. Einfache Lampen im selben Raum stehen von selbst wieder da. */
export function ecke_setzen(p: Lichtentwurf, hier: string[], nr: number, name: string, regler: ReglerPlan[]): Lichtentwurf {
	const bleibt = new Set(regler.map((r) => r.lampen[0]));
	const heraus = (p.ecken[nr]?.regler ?? []).filter((r) => !bleibt.has(r.lampen[0]) && (!frei(r) || !hier.includes(r.lampen[0])));
	const ecken = [...p.ecken];
	ecken.splice(nr, 1, ...(regler.length ? [{ name, regler }] : []));
	return { ...p, ecken, regler: [...p.regler.filter((r) => !bleibt.has(r.lampen[0])), ...heraus] };
}

/** Beim Bearbeiten einer Gruppe bleiben die übrigen Regler in ihrer Reihenfolge. Eine Lampe darf nie zweimal vorkommen. */
export function regler_setzen(p: Lichtentwurf, alt: ReglerPlan | undefined, ziel: number, neu: ReglerPlan[]): Lichtentwurf {
	// Eine automatisch angezeigte Lampe soll nicht allein durch Öffnen vor allen anderen stehen.
	if (alt && ziel === -1 && frei(alt) && neu.length === 1 && frei(neu[0]) && alt.lampen[0] === neu[0].lampen[0] &&
		!p.ecken.some((e) => e.regler.some((r) => r.lampen.includes(alt.lampen[0])))) return p;
	const gewaehlt = new Set(neu.flatMap((r) => r.lampen));
	const ersetzen = (liste: ReglerPlan[], ecke: number) => {
		const l: ReglerPlan[] = [];
		let eingesetzt = false;
		for (const r of liste) {
			if (r.lampen[0] === alt?.lampen[0] || r.lampen.some((id) => gewaehlt.has(id))) {
				if (ecke === ziel && !eingesetzt) {
					l.push(...neu);
					eingesetzt = true;
				}
			} else l.push(r);
		}
		if (ziel === ecke && !eingesetzt) l.push(...neu);
		return l;
	};
	const ecken = p.ecken.map((e, i) => ({ ...e, regler: ersetzen(e.regler, i) }));
	return { ...p, ecken, regler: ersetzen(p.regler, -1), ohne: p.ohne.filter((id) => !gewaehlt.has(id)) };
}

export function regler_aufloesen(p: Lichtentwurf, hier: string[], nr: number, r: ReglerPlan): Lichtentwurf {
	// Aus einer Gruppe werden einzelne Regler. Beim Entfernen eines einzelnen Reglers bleibt die Lampe in ihrem Heimatraum.
	const einzeln = r.lampen.filter((id) => nr !== -1 || (r.lampen.length > 1 && !hier.includes(id))).map((id) => ({ lampen: [id] }));
	return regler_setzen(p, r, nr, einzeln);
}

export function wieder_zeigen(p: Lichtentwurf, hier: string[], id: string): Lichtentwurf {
	if (!hier.includes(id)) return regler_setzen(p, undefined, -1, [{ lampen: [id] }]);
	return { ...p, ohne: p.ohne.filter((x) => x !== id) };
}
