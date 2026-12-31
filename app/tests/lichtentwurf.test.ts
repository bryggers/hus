import { expect, it } from 'vitest';
import { ecke_setzen, einzelne, entwurf, regler_aufloesen, regler_setzen, wieder_zeigen } from '#lib/lichtentwurf';
import { lichtplan_lesen } from '#lib/server/raumlicht';

const hier = ['light.sofa', 'light.tisch', 'light.regal'];
const regal = { lampen: ['light.regal'] };
const tisch = { name: 'Tisch', lampen: ['light.tisch', 'light.pendel'], schalter: true as const };

it('lässt eine Lampe nach „Fertig“ ohne Änderung an ihrem Platz zwischen den anderen', () => {
	const p = entwurf({});
	const r = einzelne(p, hier)[2];
	expect(regler_setzen(p, r, -1, [regal])).toEqual(p);
});

it('behält beim Auflösen der Ecke die Gruppe, eine fremde Lampe und die gerade nicht erreichbare Lampe', () => {
	const andere = { lampen: ['light.nebenan'] };
	const fehlt = { lampen: ['light.fehlt'] };
	const p = entwurf({ regler: [tisch, andere, fehlt], nebenan: [{ raum: 'flur' }], ohne: ['light.sofa'] });
	const e = ecke_setzen(p, hier, 0, 'Essen', [tisch, andere, fehlt, regal]);
	expect(e.regler).toEqual([]);
	expect(e.ecken[0].regler).toHaveLength(4);
	expect(einzelne(e, hier)).toEqual([]);
	expect(ecke_setzen(e, hier, 0, '', [])).toEqual(p);
	expect(p.ecken).toEqual([]);
});

it('zieht eine Lampe aus den einzelnen Reglern in eine Gruppe und löst die Gruppe in der Ecke wieder auf', () => {
	const p = entwurf({ ecken: [{ name: 'Essen', regler: [tisch] }], regler: [regal] });
	const gruppe = { ...tisch, lampen: [...tisch.lampen, 'light.regal'] };
	const neu = regler_setzen(p, tisch, 0, [gruppe]);
	expect(neu.regler).toEqual([]);
	expect(neu.ecken[0].regler).toEqual([gruppe]);
	const getrennt = gruppe.lampen.map((id) => ({ lampen: [id] }));
	const ende = regler_setzen(neu, gruppe, 0, getrennt);
	expect(ende.ecken[0].regler).toEqual(getrennt);
	expect(lichtplan_lesen({ zimmer: ende })).toHaveProperty('plan');
});

it('nimmt einen Regler aus der Ecke heraus, ohne die restlichen zu vertauschen', () => {
	const sofa = { lampen: ['light.sofa'] };
	const p = entwurf({ ecken: [{ name: 'Lesen', regler: [sofa, tisch, regal] }] });
	const neu = regler_setzen(p, tisch, -1, [tisch]);
	expect(neu.regler).toEqual([tisch]);
	expect(neu.ecken[0].regler).toEqual([sofa, regal]);
});

it('behält eine fremde Lampe beim Auflösen der Gruppe, bis man sie einzeln aus dem Raum entfernt', () => {
	const fremd = { lampen: ['light.pendel'] };
	const p = entwurf({ regler: [tisch] });
	const getrennt = regler_aufloesen(p, hier, -1, tisch);
	expect(getrennt.regler).toEqual([fremd]);
	expect(einzelne(getrennt, hier)).toContainEqual({ lampen: ['light.tisch'] });
	expect(regler_aufloesen(getrennt, hier, -1, fremd)).toEqual(entwurf({}));
});

it('zeigt ausgeblendete Lampen aus dem Zimmer in der normalen Reihenfolge und fremde mit eigenem Regler', () => {
	const p = entwurf({ ohne: ['light.sofa', 'light.pendel'] });
	const neu = wieder_zeigen(wieder_zeigen(p, hier, 'light.sofa'), hier, 'light.pendel');
	expect(einzelne(neu, hier).map((r) => r.lampen[0])).toEqual(hier);
	expect(neu.regler).toEqual([{ lampen: ['light.pendel'] }]);
	expect(neu.ohne).toEqual([]);
});
