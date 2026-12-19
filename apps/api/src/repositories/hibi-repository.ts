import { safeTry } from "@life-console/core";
import { meals } from "@life-console/db";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";

// 削除後に本人が復元しても、以前の共有状態をそのまま復活させない。
export const restoredMealIds = (binding: D1Database) => safeTry(async () => {
  const rows = await drizzle(binding).select({ id: meals.id }).from(meals).where(eq(meals.restored, true));
  return new Set(rows.map((r) => r.id));
});
