import paket from '../../../package.json' with { type: 'json' };

export const VERSION = paket.version;
/** Wo der Quelltext dieser Fassung liegt. Wer Hus verändert, trägt in package.json seine Adresse ein (AGPL, Abschnitt 13). */
export const QUELLTEXT = paket.homepage;
