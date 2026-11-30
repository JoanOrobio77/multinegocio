const DEFAULT_WAIT_SECONDS = 60;

function waitSeconds(retryAfter: string | null) {
  if (!retryAfter) return DEFAULT_WAIT_SECONDS;
  const trimmed = retryAfter.trim();
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return seconds > 0 ? seconds : DEFAULT_WAIT_SECONDS;
  }
  const when = Date.parse(trimmed);
  if (Number.isNaN(when)) return DEFAULT_WAIT_SECONDS;
  const seconds = Math.ceil((when - Date.now()) / 1000);
  return seconds > 0 ? seconds : DEFAULT_WAIT_SECONDS;
}

export function groqBusyMessage(status: number, retryAfter: string | null) {
  if (status !== 429) return null;
  return `La IA está ocupada. Intenta de nuevo en ${waitSeconds(retryAfter)} segundos.`;
}

// Si el error es de capacidad (Groq ocupado), devuelve cuántos segundos esperar.
export function esperaPorOcupado(message: string): number | null {
  const match = /^La IA está ocupada\. Intenta de nuevo en (\d+) segundos\.$/.exec(message);
  return match ? Number(match[1]) : null;
}
