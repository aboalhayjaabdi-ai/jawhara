/** Escapes LIKE/ILIKE wildcards so `.ilike(column, escapeLike(value))` is a case-insensitive exact
 * match. Without it, the "_" common in e-mail addresses matches any character. */
export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, "\\$&");
}
