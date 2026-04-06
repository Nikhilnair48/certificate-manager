export function isAllowedDomain(domain: string): boolean {
  const raw = process.env.ALLOWED_CERT_DOMAINS || "sandrit.ai";
  if(raw === "*") {
    return true;
  }
  const suffixes = raw.split(",").map(s => s.trim().toLowerCase()).filter(Boolean);
  const d = domain.trim().toLowerCase();
  return suffixes.some(sfx => d === sfx || d.endsWith("." + sfx));
}