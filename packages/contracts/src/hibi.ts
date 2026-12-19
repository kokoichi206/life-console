import { z } from "zod";

export const mealEstimateSchema = z.object({
  calories: z.number().int().nonnegative(),
  protein: z.number().nonnegative(),
  fat: z.number().nonnegative(),
  carbs: z.number().nonnegative(),
});
export const hibiSourceSchema = z.object({
  baseline: z.number().nullable(),
  records: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(["meal", "weight"]),
      date: z.string(),
      recorded: z.string(),
      photos: z.array(z.string()),
      memo: z.string(),
      manual: z.number().nullable(),
      estimate: mealEstimateSchema.nullable(),
      kg: z.number().nullable(),
      bodyFat: z.number().nullable(),
      privateOnly: z.boolean(),
    }),
  ),
});
