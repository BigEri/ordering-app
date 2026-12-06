/**
 * Fluid compute na Vercelu drží na jedné instanci víc requestů najednou:
 * odeslání objednávky, zápis webhooku z Dotykačky a poll tabletu.
 * `connection_limit=1` je nechá čekat na jediné spojení, pool timeout (P2024)
 * a funkce objednávky pak spadne na limitu 60 s — do pokladny se nic nedostane.
 */
export const SERVERLESS_PRISMA_CONNECTION_LIMIT = 5;

export function applyServerlessPoolParams(raw: string, onVercel: boolean): string {
  if (!onVercel) return raw;
  let url = raw;
  const forced = String(SERVERLESS_PRISMA_CONNECTION_LIMIT);
  if (new RegExp(`[?&]connection_limit=1(?=&|$)`).test(url)) {
    url = url.replace(/([?&]connection_limit=)1(?=&|$)/, `$1${forced}`);
  } else if (!/[?&]connection_limit=/.test(url)) {
    const sep = url.includes("?") ? "&" : "?";
    url = `${url}${sep}connection_limit=${forced}`;
  }
  if (!/[?&]pool_timeout=/.test(url)) {
    url = `${url}&pool_timeout=20`;
  }
  return url;
}
