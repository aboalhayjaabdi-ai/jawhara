// Imported first by every test file. The Supabase service client is created when its module is
// imported, so it needs a URL and key; these point nowhere, so a test can never reach the real
// database or send anything.
process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:9";
process.env.SUPABASE_SERVICE_ROLE_KEY = "test";
process.env.NEXT_PUBLIC_SITE_URL = "https://www.jawhara.se";
delete process.env.RESEND_API_KEY;
delete process.env.ANTHROPIC_API_KEY;
delete process.env.HTTPS_PROXY;
delete process.env.https_proxy;

// No network in unit tests: every request (Supabase, Resend, 17TRACK) gets an empty JSON list at once.
globalThis.fetch = (async () => new Response("[]", { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch;
