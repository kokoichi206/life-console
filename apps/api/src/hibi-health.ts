import type { hibiSourceSchema } from "@life-console/contracts";
import { WorkerEntrypoint } from "cloudflare:workers";
import { z } from "zod";

import { createHandlers } from "./app";
import { restoredMealIds } from "./repositories/hibi-repository";
import { createNutritionRepository } from "./repositories/nutrition-repository";
import { parseApiEnvironment, type ApiEnvironment } from "./shared/environment";

// 名前付き Service Binding に限定し、本人用の HTTP ルートや共有リンクには登録しない。
export class HibiHealth extends WorkerEntrypoint<ApiEnvironment> {
  override async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const env = parseApiEnvironment(this.env);
    const health = createHandlers(env);
    if (request.method !== "GET") return new Response(null, { status: 405 });
    if (url.pathname === "/photo") {
      const photo = await health.readMealPhoto(
        url.searchParams.get("id") ?? "",
        url.searchParams.get("blur") === "1" ? "blurred" : "original",
      );
      if (!photo.ok) return new Response(null, { status: photo.error.code === "not_found" ? 404 : 503 });
      return new Response(photo.value.body, {
        headers: { "Content-Type": photo.value.contentType, "Cache-Control": "no-store" },
      });
    }
    const range = z.object({ from: z.iso.date(), to: z.iso.date() }).safeParse(Object.fromEntries(url.searchParams));
    if (url.pathname !== "/records" || !range.success) return new Response(null, { status: 400 });
    const [meals, weights, nutrition, baseline, restored] = await Promise.all([
      health.listMeals(range.data),
      health.listWeights(),
      createNutritionRepository(env.DB).list(range.data),
      health.getCalorieBaseline(),
      restoredMealIds(env.DB),
    ]);
    if (!meals.ok || !weights.ok || !nutrition.ok || !baseline.ok || !restored.ok) return new Response(null, { status: 503 });
    const estimates = new Map(nutrition.value.map((row) => [row.mealId, row]));
    const from = Date.parse(range.data.from + "T00:00:00+09:00");
    const until = Date.parse(range.data.to + "T00:00:00+09:00") + 86400000;
    const result: z.infer<typeof hibiSourceSchema> = {
      baseline: baseline.value?.dailyExpenditureKcal ?? null,
      records: [
        ...meals.value.map((m) => {
          const item = estimates.get(m.id),
            e = item?.estimate;
          return {
            id: "meal-" + m.id,
            kind: "meal" as const,
            date: m.occurredAt,
            recorded: m.recordedAt,
            memo: m.memo,
            manual: item?.manualCaloriesKcal ?? null,
            estimate: e
              ? { calories: e.caloriesKcal, protein: e.proteinGrams, fat: e.fatGrams, carbs: e.carbohydrateGrams }
              : null,
            photos: [...(m.photoId ? [m.photoId] : []), ...m.additionalPhotoIds].map(
              (id) =>
                "/photo?" + new URLSearchParams({ id, blur: m.blurredPhotoIds.includes(id) ? "1" : "0" }).toString(),
            ),
            kg: null,
            bodyFat: null,
            privateOnly: restored.value.has(m.id),
          };
        }),
        ...weights.value
          .filter((w) => Date.parse(w.occurredAt) >= from && Date.parse(w.occurredAt) < until)
          .map((w) => ({
            id: "weight-" + w.id,
            kind: "weight" as const,
            date: w.occurredAt,
            recorded: w.recordedAt,
            kg: w.weightKg,
            bodyFat: w.bodyFatPercent,
            photos: [],
            manual: null,
            memo: "",
            estimate: null,
            privateOnly: w.source === "csv",
          })),
      ],
    };
    return Response.json(result);
  }
}
