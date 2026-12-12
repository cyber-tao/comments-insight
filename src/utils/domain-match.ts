/** A parent rule only matches at a DNS label boundary. Prefer the most specific valid one. */
export function findMatchingDomain<T extends { domain: string }>(
  hostname: string,
  entries: readonly T[],
  isValid?: (entry: T) => boolean,
): T | undefined {
  const host = hostname.trim().toLowerCase();
  const matches = entries.filter((entry) => {
    const domain = entry.domain.trim().toLowerCase();
    return domain && (host === domain || host.endsWith('.' + domain));
  });
  matches.sort((a, b) => b.domain.trim().length - a.domain.trim().length);
  return isValid ? matches.find(isValid) : matches[0];
}
