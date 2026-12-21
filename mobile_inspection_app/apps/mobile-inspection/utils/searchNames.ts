/** Text as names are compared: upper case, letters and digits only ("a/s" is "AS"). */
export function comparable(text: string): string {
  return text.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

/**
 * The names in a short fixed list (a field's usual values) that contain
 * `query`, ignoring case, spaces and punctuation ("back seat" finds
 * Backseat): those starting with it first, otherwise in the list's order.
 * All of them before anything is typed. Ids are the names' places in the list.
 */
export function searchNames(
  names: readonly string[],
  query: string,
): { id: number; name: string }[] {
  const wanted = comparable(query);
  const matches = names
    .map((name, id) => ({ id, name, key: comparable(name) }))
    .filter(({ key }) => key.includes(wanted));
  const startsWith = matches.filter(({ key }) => key.startsWith(wanted));
  return [...startsWith, ...matches.filter((match) => !startsWith.includes(match))].map(
    ({ id, name }) => ({ id, name }),
  );
}
