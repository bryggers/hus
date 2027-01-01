import type { RequestHandler } from './$types';
import { schluessel_gilt } from '#lib/server/api_schluessel';
import { programmstrom } from '#lib/server/ereignisse';

/** Ereigniskanal für Programme (docs/api.md). Offene Seiten hören `/live`. */
export const GET: RequestHandler = ({ request, locals }) => {
	const { id, freigaben } = locals.schluessel!;
	return programmstrom(request.signal, id, freigaben, () => schluessel_gilt(id, (s) => JSON.stringify(s.freigaben) === JSON.stringify(freigaben)));
};
