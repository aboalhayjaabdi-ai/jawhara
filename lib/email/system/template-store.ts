import { supabaseService } from "@/lib/supabase/service-client";
import { TEMPLATES, getTemplateDef, type TemplateContent, type TemplateDef } from "./catalog";
import { sanitizePlain, sanitizeTemplateHtml } from "./sanitize";

if (typeof window !== "undefined") {
  throw new Error("lib/email/system/template-store.ts must never be imported into client code");
}

export type StoredTemplate = {
  def: TemplateDef;
  id: string | null;
  live: TemplateContent;
  draft: TemplateContent;
  hasDraftChanges: boolean;
  differsFromDefault: boolean;
  publishedAt: string | null;
  updatedAt: string | null;
};

function pick(v: unknown, fallback: string): string {
  return typeof v === "string" ? v : fallback;
}

function rowToContent(row: Record<string, any> | null, def: TemplateDef, draft: boolean): TemplateContent {
  const d = def.defaults;
  if (!row) return { ...d };
  const pre = draft ? "draft_" : "";
  return {
    subject: pick(row[`${pre}subject`], d.subject) || d.subject,
    preheader: pick(row[`${pre}preheader`], d.preheader),
    heading: pick(row[`${pre}heading`], d.heading),
    introHtml: pick(row[`${pre}intro_html`], d.introHtml),
    outroHtml: pick(row[`${pre}outro_html`], d.outroHtml),
    buttonLabel: pick(row[`${pre}button_label`], d.buttonLabel),
  };
}

function same(a: TemplateContent, b: TemplateContent): boolean {
  return (Object.keys(a) as (keyof TemplateContent)[]).every((k) => (a[k] ?? "") === (b[k] ?? ""));
}

const cache = new Map<string, { at: number; value: TemplateContent }>();

/** Published copy for real sends. Falls back to the code default when no row exists yet. */
export async function getLiveTemplateContent(key: string): Promise<{ def: TemplateDef; content: TemplateContent }> {
  const def = getTemplateDef(key);
  if (!def) throw new Error(`Okänd e-postmall: ${key}`);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 15_000) return { def, content: hit.value };
  const { data } = await supabaseService.from("email_templates").select("*").eq("key", key).maybeSingle();
  const content = rowToContent(data, def, false);
  cache.set(key, { at: Date.now(), value: content });
  return { def, content };
}

export async function listStoredTemplates(): Promise<StoredTemplate[]> {
  const { data } = await supabaseService.from("email_templates").select("*");
  const byKey = new Map((data ?? []).map((r: any) => [r.key, r]));
  return TEMPLATES.map((def) => toStored(def, byKey.get(def.key) ?? null));
}

function toStored(def: TemplateDef, row: Record<string, any> | null): StoredTemplate {
  const live = rowToContent(row, def, false);
  const draft = row ? rowToContent(row, def, true) : live;
  return {
    def,
    id: row?.id ?? null,
    live,
    draft,
    hasDraftChanges: !same(live, draft),
    differsFromDefault: !same(live, def.defaults),
    publishedAt: row?.published_at ?? null,
    updatedAt: row?.updated_at ?? null,
  };
}

export async function getStoredTemplate(key: string): Promise<StoredTemplate | null> {
  const def = getTemplateDef(key);
  if (!def) return null;
  const { data } = await supabaseService.from("email_templates").select("*").eq("key", key).maybeSingle();
  return toStored(def, data ?? null);
}

export function cleanContent(input: Partial<TemplateContent>, def: TemplateDef): TemplateContent {
  return {
    subject: sanitizePlain(input.subject ?? def.defaults.subject, 200) || def.defaults.subject,
    preheader: sanitizePlain(input.preheader ?? "", 200),
    heading: sanitizePlain(input.heading ?? "", 200),
    introHtml: sanitizeTemplateHtml(input.introHtml ?? ""),
    outroHtml: sanitizeTemplateHtml(input.outroHtml ?? ""),
    buttonLabel: sanitizePlain(input.buttonLabel ?? "", 60),
  };
}

async function ensureRow(def: TemplateDef, adminId: string | null): Promise<void> {
  const d = def.defaults;
  await supabaseService.from("email_templates").upsert(
    {
      key: def.key,
      name: def.name,
      category: def.group,
      description: def.description,
      subject: d.subject,
      heading: d.heading,
      intro_html: d.introHtml,
      outro_html: d.outroHtml,
      preheader: d.preheader,
      button_label: d.buttonLabel,
      draft_subject: d.subject,
      draft_heading: d.heading,
      draft_intro_html: d.introHtml,
      draft_outro_html: d.outroHtml,
      draft_preheader: d.preheader,
      draft_button_label: d.buttonLabel,
      updated_by: adminId,
    },
    { onConflict: "key", ignoreDuplicates: true }
  );
}

export async function saveTemplateDraft(key: string, input: Partial<TemplateContent>, adminId: string): Promise<void> {
  const def = getTemplateDef(key);
  if (!def) throw new Error("Okänd mall");
  await ensureRow(def, adminId);
  const c = cleanContent(input, def);
  const { error } = await supabaseService
    .from("email_templates")
    .update({
      draft_subject: c.subject,
      draft_preheader: c.preheader,
      draft_heading: c.heading,
      draft_intro_html: c.introHtml,
      draft_outro_html: c.outroHtml,
      draft_button_label: c.buttonLabel,
      updated_at: new Date().toISOString(),
      updated_by: adminId,
    })
    .eq("key", key);
  if (error) throw new Error(error.message);
}

export async function publishTemplate(key: string, adminId: string): Promise<void> {
  const stored = await getStoredTemplate(key);
  if (!stored) throw new Error("Okänd mall");
  await ensureRow(stored.def, adminId);
  const c = stored.draft;
  const now = new Date().toISOString();
  const { error } = await supabaseService
    .from("email_templates")
    .update({
      subject: c.subject,
      preheader: c.preheader,
      heading: c.heading,
      intro_html: c.introHtml,
      outro_html: c.outroHtml,
      button_label: c.buttonLabel,
      published_at: now,
      published_by: adminId,
      updated_at: now,
      updated_by: adminId,
    })
    .eq("key", key);
  cache.delete(key);
  if (error) throw new Error(error.message);
}

/** "Återställ till original": the code default becomes the draft (publish to make it live). */
export async function resetTemplateDraft(key: string, adminId: string): Promise<void> {
  const def = getTemplateDef(key);
  if (!def) throw new Error("Okänd mall");
  await saveTemplateDraft(key, def.defaults, adminId);
}

export async function discardTemplateDraft(key: string, adminId: string): Promise<void> {
  const stored = await getStoredTemplate(key);
  if (!stored) throw new Error("Okänd mall");
  await saveTemplateDraft(key, stored.live, adminId);
}
