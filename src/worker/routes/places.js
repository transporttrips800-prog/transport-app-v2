import { HttpError, ok, readJson, requireSameOrigin } from "../lib/http.js";
import { requirePermission, requireUser } from "../lib/auth.js";
import { createPlace, suggestPlaces } from "../lib/places.js";
import { audit } from "../lib/audit.js";
import { str } from "../lib/validate.js";

export default function placesRoutes(router) {
  router.get("/api/places/suggest", async ({ request, env, url }) => {
    await requireUser(env, request);
    const q = String(url.searchParams.get("q") || "").trim();
    const kind = String(url.searchParams.get("kind") || "all").trim();
    const limit = Math.min(50, Math.max(1, Number(url.searchParams.get("limit") || 20)));
    const data = await suggestPlaces(env, q, kind, limit);
    return ok(data);
  });

  router.post("/api/places", async ({ request, env }) => {
    requireSameOrigin(request);
    const { user } = await requirePermission(env, request, "tripAdd");
    const body = await readJson(request);
    const name = str(body.name, "اسم المدينة أو الدولة", { required: true, max: 200 });
    const kind = String(body.kind || "domestic") === "foreign" ? "foreign" : "domestic";
    const country = str(body.country, "الدولة", { max: 100 });
    if (!["domestic", "foreign"].includes(kind)) {
      throw new HttpError(400, "نوع المكان غير صحيح.", "validation");
    }
    const row = await createPlace(env, {
      name,
      kind,
      country,
      aliases: str(body.aliases, "الأسماء البديلة", { max: 500 }),
      status: body.status === "معتمد" ? "معتمد" : "مقترح",
      user,
    });
    await audit(env, user, "أماكن", "إضافة مكان", String(row.id), `${row.name} (${row.kind === "foreign" ? "دولة خارجية" : "مدينة محلية"})`);
    return ok({ item: row }, 201);
  });
}
