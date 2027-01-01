/** Kennung dieser Instanz und was eingerichtet ist, für `GET /api/v1/info` (docs/api.md). */
import { eq } from 'drizzle-orm';
import { HAUSHALT_NAME, METRIK_URL, SCHALTEN } from '$app/env/private';
import { anmeldung_konfig } from './anmeldung_konfig';
import { db } from './db';
import { haushalt } from './db/schema';
import { VERSION } from './fassung';
import { zugang_lesen } from './ha/zugang';
import { direkte_origin_lesen, ha_seitenpfad } from './ingress';

/** Legt die eine Zeile beim ersten Aufruf an. */
export async function instanz_id(): Promise<string> {
	await db.insert(haushalt).values({ id: 1 }).onConflictDoNothing();
	const [z] = await db.select().from(haushalt).where(eq(haushalt.id, 1));
	return z.instanzId;
}

export async function instanz_info() {
	const [id, ha] = await Promise.all([instanz_id(), zugang_lesen()]);
	return {
		app: 'hus' as const,
		version: VERSION,
		instanz_id: id,
		haushalt_name: HAUSHALT_NAME ?? null,
		link: direkte_origin_lesen(),
		ha_pfad: ha_seitenpfad(),
		funktionen: { home_assistant: ha !== null, schalten: SCHALTEN && !ha?.nurLesen, metriken: Boolean(METRIK_URL), oidc: anmeldung_konfig().oidc !== null }
	};
}
