import { corsHeaders, json, requireAdmin } from "../_shared/supabase.ts";
import { geocodeLookup, locationNotFoundHint } from "../_shared/geocode.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (!requireAdmin(req)) return json({ error: "Unauthorized" }, 401);

  try {
    const q = new URL(req.url).searchParams.get("q");
    if (!q || !q.trim()) return json({ error: "Provide q (address or place name)" }, 400);
    const result = await geocodeLookup(q.trim());
    if (!result) return json({ ok: false, error: `Could not find "${q}". ${locationNotFoundHint()}` }, 404);
    return json({ ok: true, ...result });
  } catch (e) {
    return json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
