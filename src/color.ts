const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/**
 * Normalise a hex colour to lowercase `#rrggbb`.
 * Accepts `#rgb` and `#rrggbb`; returns null for anything else.
 */
export function normalizeColor(input: string): string | null {
  const value = input.trim();
  if (!HEX_COLOR.test(value)) return null;
  const hex = value.slice(1).toLowerCase();
  if (hex.length === 3) {
    const [red, green, blue] = hex;
    return `#${red}${red}${green}${green}${blue}${blue}`;
  }
  return `#${hex}`;
}
