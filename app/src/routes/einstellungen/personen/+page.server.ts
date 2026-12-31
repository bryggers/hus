import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

/** Wer dazugehört, steht im Rahmen (../+layout.server.ts), die Aktionen in ../+page.server.ts. */
export const load: PageServerLoad = ({ locals }) => {
	if (locals.benutzer!.rolle !== 'alles') redirect(303, '/einstellungen');
};
