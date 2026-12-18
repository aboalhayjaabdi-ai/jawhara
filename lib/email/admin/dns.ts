/**
 * Read-only DNS check for the sending domain (via Google's public DNS-over-HTTPS). Never changes
 * anything; it only shows whether SPF, DKIM, DMARC and MX look right for sending and receiving.
 */
export type DnsCheck = { name: string; label: string; ok: boolean | null; value: string | null; advice: string | null };

async function resolve(name: string, type: "TXT" | "MX" | "CNAME"): Promise<string[] | null> {
  try {
    const res = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${type}`, { next: { revalidate: 600 } });
    if (!res.ok) return null;
    const json = (await res.json()) as { Answer?: Array<{ data: string; type: number }> };
    const want = type === "TXT" ? 16 : type === "MX" ? 15 : 5;
    return (json.Answer ?? []).filter((a) => a.type === want).map((a) => a.data.replace(/^"|"$/g, "").replace(/"\s*"/g, ""));
  } catch {
    return null;
  }
}

export async function checkEmailDns(domain = "jawhara.se", inboundDomain: string | null = null): Promise<DnsCheck[]> {
  const [spfRoot, dkim, dmarc, mx, sendMx, sendSpf, inboundMx] = await Promise.all([
    resolve(domain, "TXT"),
    resolve(`resend._domainkey.${domain}`, "TXT"),
    resolve(`_dmarc.${domain}`, "TXT"),
    resolve(domain, "MX"),
    resolve(`send.${domain}`, "MX"),
    resolve(`send.${domain}`, "TXT"),
    inboundDomain ? resolve(inboundDomain, "MX") : Promise.resolve(null),
  ]);
  const checks: DnsCheck[] = [];
  const spf = spfRoot?.find((t) => t.startsWith("v=spf1")) ?? null;
  checks.push({ name: domain, label: "SPF (huvuddomänen)", ok: spfRoot === null ? null : !!spf, value: spf, advice: spf ? null : "Ingen SPF-post hittades." });
  checks.push({ name: `resend._domainkey.${domain}`, label: "DKIM för Resend", ok: dkim === null ? null : !!dkim?.some((t) => t.includes("p=")), value: dkim?.[0]?.slice(0, 60) ?? null, advice: dkim?.length ? null : "DKIM-nyckeln från Resend saknas. Utan den hamnar mejl oftare i skräpposten." });
  const spfSend = sendSpf?.find((t) => t.startsWith("v=spf1")) ?? null;
  checks.push({ name: `send.${domain}`, label: "Return-path (SPF + MX för Resend)", ok: sendMx === null ? null : !!sendMx?.length && !!spfSend, value: [sendMx?.[0], spfSend].filter(Boolean).join(" · ") || null, advice: sendMx?.length && spfSend ? null : "Resends return-path-poster (MX och SPF på send.) saknas." });
  const dm = dmarc?.find((t) => t.startsWith("v=DMARC1")) ?? null;
  const policy = dm?.match(/p=(\w+)/)?.[1] ?? null;
  checks.push({
    name: `_dmarc.${domain}`,
    label: "DMARC",
    ok: dmarc === null ? null : !!dm,
    value: dm,
    advice: !dm ? "Ingen DMARC-post. Lägg till minst v=DMARC1; p=none." : policy === "none" ? "Policyn är p=none (bara övervakning). Kan skärpas till quarantine när rapporterna visar att alla legitima utskick klarar SPF/DKIM. Ändra inte utan att först kontrollera rapporterna." : null,
  });
  checks.push({ name: domain, label: "MX (kundmejl till support@)", ok: mx === null ? null : !!mx?.length, value: mx?.join(", ") ?? null, advice: mx?.length ? null : "Ingen MX-post: mejl till domänen kan inte tas emot." });
  if (inboundDomain) checks.push({ name: inboundDomain, label: "MX för inkommande till inkorgen", ok: inboundMx === null ? null : !!inboundMx?.length, value: inboundMx?.join(", ") ?? null, advice: inboundMx?.length ? null : `Lägg till Resends MX-post för ${inboundDomain} (se Resend → Domains → Receiving).` });
  return checks;
}
