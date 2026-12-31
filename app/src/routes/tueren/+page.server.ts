import type { PageServerLoad } from './$types';
import { passkey_geht } from '#lib/geraet';
import { hat_passkey } from '#lib/server/passkey';
import { protokoll_lesen } from '#lib/server/protokoll';

export const load: PageServerLoad = async ({ locals, depends }) => {
	depends('app:protokoll');
	const b = locals.benutzer!;
	if (b.rolle !== 'alles') return { protokoll: [], face_id: false, passkey_geht: false };
	const [protokoll, face_id] = await Promise.all([protokoll_lesen(), hat_passkey(b.id, locals.herkunft!)]);
	return { protokoll, face_id, passkey_geht: passkey_geht(locals.herkunft) };
};
