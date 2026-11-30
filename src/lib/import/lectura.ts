// Una lectura en segundo plano que lleva más de este tiempo sin terminar se considera atascada
// y el dueño puede reintentarla.
export const STUCK_AFTER_MS = 5 * 60_000;

export function lecturaAtascada(desde: string | null | undefined, now = Date.now()) {
  return !!desde && Date.parse(desde) < now - STUCK_AFTER_MS;
}
