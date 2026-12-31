/** Was sich der Server zu Aufträgen merkt, neu mit jedem Start: was ankam und wer angehalten hat, und was jeder Antrieb gerade tut. */
import { Reihenfolge } from '#lib/reihenfolge';
import { Fahrten } from './fahrten';

export const reihenfolge = new Reihenfolge(performance.timeOrigin);
export const fahrten = new Fahrten(performance.timeOrigin);
