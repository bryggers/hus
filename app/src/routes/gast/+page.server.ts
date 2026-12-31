import { redirect } from '@sveltejs/kit';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { PageServerLoad } from './$types';
import { db } from '#lib/server/db';
import { benutzer } from '#lib/server/db/schema';
import { ausgesperrt, ist_gast } from '#lib/server/gaeste';

const vorname = (name: string) => name.trim().split(/\s+/)[0];

/** Für einen Gast, solange der Gäste-Modus aus ist. Vom Haus steht hier nur, wer ihn hereinlassen kann. */
export const load: PageServerLoad = async ({ locals }) => {
	const b = locals.benutzer!;
	if (!ausgesperrt(b)) redirect(303, '/jetzt');
	const erwachsene = await db.select().from(benutzer).where(and(eq(benutzer.rolle, 'alles'), isNull(benutzer.entferntAm))).orderBy(asc(benutzer.anzeigename));
	return { name: vorname(b.anzeigename), wer: erwachsene.filter((x) => !ist_gast(x)).map((x) => vorname(x.anzeigename)) };
};
