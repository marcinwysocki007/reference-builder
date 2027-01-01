// The exported PDFs go to families and partner agencies, who must not see which
// agency the caregiver works for. Comma-separated list, override via env.
const NAMES = (process.env.AGENCY_NAMES ?? "Vitanas")
  .split(",")
  .map((n) => n.trim())
  .filter(Boolean);

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Name with a web ending ("vitanas.pl") or the Polish legal form behind it.
const pattern = () =>
  new RegExp(
    `(?:www\\.)?(?:${NAMES.map(escape).join("|")})(?:\\.[a-z]{2,}\\b|\\s+sp\\.?\\s*z\\s*o\\.?\\s*o\\.?)?`,
    "gi",
  );

export const AGENCY_NAMES_LABEL = NAMES.join(", ");

export function namesAgency(text: string | null | undefined): boolean {
  return NAMES.length > 0 && !!text && pattern().test(text);
}

export function withoutAgencyName(text: string): string {
  return NAMES.length > 0 ? text.replace(pattern(), "Agentur") : text;
}
