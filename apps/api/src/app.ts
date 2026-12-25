import { timingSafeEqual } from "node:crypto";

import { zValidator } from "@hono/zod-validator";
import { businessQuerySchema, businessCommandSchema, businessReportSchema } from "@life-console/contracts";
import { calendarRangeSchema, collectionSettingsSchema, updateCalendarEventSchema } from "@life-console/contracts";
import { createAgentQuestionSchema, answerAgentQuestionSchema } from "@life-console/contracts";
import { importWorkConfirmationsSchema } from "@life-console/contracts";
import { createConnectorScheduleSchema, updateConnectorScheduleSchema } from "@life-console/contracts";
import { shoppingNameSchema, updateShoppingItemSchema, shoppingLinkSchema } from "@life-console/contracts";
import { calorieBaselineSchema, nutritionAnalysisPayloadSchema, saveMealCaloriesSchema, saveNutritionEstimateSchema } from "@life-console/contracts";
import { mealGalleryQuerySchema, mealPeriodQuerySchema, mealRangeQuerySchema, stravaActivityQuerySchema, registerMonitorsSchema, reportMonitoringSchema, monitoringHistoryQuerySchema } from "@life-console/contracts";
import { stravaCaloriesQuerySchema, stravaCaloriesReconcileSchema, stravaCaloriesFetchSchema, stravaCaloriesPlanSchema } from "@life-console/contracts";
import { abstinenceEventSchema, abstinenceGoalSchema, weightGoalSchema, pushEndpointInputSchema, pushSubscriptionSchema, assignRepositorySchema, agentReportSchema, claimJobSchema, classifyConversationSchema, completeJobSchema, createAgentJobSchema, createAssetBalanceSchema, createConnectorSyncSchema, createConversationReplySchema, createReplyDraftsSchema, editReplyDraftSchema, saveReplyDraftSchema, createFinanceAdjustmentSchema, createFinanceTransactionSchema, createMealSchema, updateMealSchema, createMealUploadSchema, createMealBlurUploadSchema, mealPhotoVariantQuerySchema, createNoteSchema, createRepositorySchema, createScheduleSchema, createTaskSchema, createWeightSchema, importConversationsSchema, jobHeartbeatSchema, listConversationsQuerySchema, promoteTaskSchema, registerRunnerSchema, runnerHeartbeatSchema, syncRepositoriesSchema, upsertSourceRepositoryMappingSchema, updateTaskSchema, weightCsvRowSchema } from "@life-console/contracts";
import { err, type Result } from "@life-console/core";
import { Hono, type Context } from "hono";
import { deleteCookie, getSignedCookie, setSignedCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";

import { createLifeConsoleHandlers } from "./handlers/life-console-handlers";
import { createAgentQuestionRepository } from "./repositories/agent-question-repository";
import { createBusinessRepository } from "./repositories/business-repository";
import { createCalendarRepository } from "./repositories/calendar-repository";
import { createConnectorScheduleRepository } from "./repositories/connector-schedule-repository";
import { D1LifeConsoleRepository } from "./repositories/d1-life-console-repository";
import { createMonitoringRepository } from "./repositories/monitoring-repository";
import { createNutritionRepository } from "./repositories/nutrition-repository";
import { createPushSubscriptionRepository } from "./repositories/push-subscription-repository";
import { createShoppingRepository } from "./repositories/shopping-repository";
import { createStravaApiRepository } from "./repositories/strava-api-repository";
import { createStravaCaloriesRepository } from "./repositories/strava-calories-repository";
import { createStravaConnectionRepository } from "./repositories/strava-connection-repository";
import { createWebPushRepository } from "./repositories/web-push-repository";
import { createWorkConfirmationRepository } from "./repositories/work-confirmation-repository";
import type { AppError } from "./shared/app-error";
import { appError } from "./shared/app-error";
import { systemClock } from "./shared/clock";
import { parseApiEnvironment, type ApiEnvironment } from "./shared/environment";
import { cryptoIdGenerator } from "./shared/id-generator";
import { requestLogging, type RequestLogVariables } from "./shared/request-logging";
import { createAbstinenceUsecase } from "./usecases/abstinence-usecase";
import { createAgentQuestionUsecase } from "./usecases/agent-question-usecase";
import { createBusinessUsecase } from "./usecases/business-usecase";
import { createCalendarUsecase } from "./usecases/calendar-usecase";
import { createConnectorScheduleUsecase } from "./usecases/connector-schedule-usecase";
import { createConversationUsecase } from "./usecases/conversation-usecase";
import { createDashboardUsecase } from "./usecases/dashboard-usecase";
import { createFinanceUsecase } from "./usecases/finance-usecase";
import { createHealthUsecase } from "./usecases/health-usecase";
import { createJobUsecase } from "./usecases/job-usecase";
import { createMealPhotoUsecase } from "./usecases/meal-photo-usecase";
import { createMonitoringUsecase } from "./usecases/monitoring-usecase";
import { createNoteUsecase } from "./usecases/note-usecase";
import { createNutritionUsecase } from "./usecases/nutrition-usecase";
import { createPushNotificationUsecase } from "./usecases/push-notification-usecase";
import { createReplyDraftUsecase } from "./usecases/reply-draft-usecase";
import { createRepositoryUsecase } from "./usecases/repository-usecase";
import { createShoppingUsecase } from "./usecases/shopping-usecase";
import { createStravaUsecase } from "./usecases/strava-usecase";
import { createTaskUsecase } from "./usecases/task-usecase";
import { createWorkConfirmationUsecase } from "./usecases/work-confirmation-usecase";

type HonoEnvironment = {
  Bindings: ApiEnvironment;
  Variables: RequestLogVariables & { environment: ApiEnvironment };
};

const identifierParameterSchema = z.object({ id: z.string().min(1).max(128) });
const photoUploadQuerySchema = mealPhotoVariantQuerySchema.extend({ token: z.string().uuid() });
const agentContextQuerySchema = z.object({
  taskId: z.string().min(1).max(128),
  repositoryId: z.string().min(1).max(128),
});
const jobReportParameterSchema = z.object({
  id: z.string().min(1).max(128),
  token: z.string().uuid(),
});

const createAgentQuestionHandlers = (environment: ApiEnvironment) => createAgentQuestionUsecase(
  createAgentQuestionRepository(environment.DB), systemClock, cryptoIdGenerator,
);

const createHandlers = (environment: ApiEnvironment) => {
  const repository = new D1LifeConsoleRepository(environment.DB, businessEnabled(environment));
  return createLifeConsoleHandlers({
    replyDrafts: createReplyDraftUsecase(repository, systemClock, cryptoIdGenerator),
    conversations: createConversationUsecase(repository, systemClock, cryptoIdGenerator),
    dashboard: createDashboardUsecase(repository),
    finance: createFinanceUsecase(repository, systemClock, cryptoIdGenerator),
    health: createHealthUsecase(repository, systemClock, cryptoIdGenerator),
    abstinence: createAbstinenceUsecase(repository, systemClock, cryptoIdGenerator),
    jobs: createJobUsecase(repository, systemClock, cryptoIdGenerator),
    mealPhotos: createMealPhotoUsecase(
      repository,
      environment.MEAL_PHOTOS,
      {
        mode: environment.PHOTO_UPLOAD_MODE,
        r2AccessKeyId: environment.R2_ACCESS_KEY_ID,
        r2AccountId: environment.R2_ACCOUNT_ID,
        r2BucketName: environment.R2_BUCKET_NAME,
        r2SecretAccessKey: environment.R2_SECRET_ACCESS_KEY,
      },
      systemClock,
      cryptoIdGenerator,
    ),
    notes: createNoteUsecase(repository, systemClock, cryptoIdGenerator),
    repositories: createRepositoryUsecase(repository, systemClock, cryptoIdGenerator),
    tasks: createTaskUsecase(repository, systemClock, cryptoIdGenerator),
  });
};

const createShoppingHandlers = (environment: ApiEnvironment) => createShoppingUsecase(createShoppingRepository(environment.DB), systemClock, cryptoIdGenerator);
const createConnectorScheduleHandlers = (environment: ApiEnvironment) => createConnectorScheduleUsecase(createConnectorScheduleRepository(environment.DB), systemClock, cryptoIdGenerator);
const shoppingLinkParameters = identifierParameterSchema.extend({ placeId: z.string().min(1).max(128) });

const createNutritionHandlers = (environment: ApiEnvironment) => createNutritionUsecase(
  createNutritionRepository(environment.DB), new D1LifeConsoleRepository(environment.DB), systemClock, cryptoIdGenerator,
);

const pushKeys = (environment: ApiEnvironment) => environment.WEB_PUSH_PUBLIC_KEY === undefined
  ? null
  : {
      publicKey: environment.WEB_PUSH_PUBLIC_KEY, privateKey: environment.WEB_PUSH_PRIVATE_KEY!, subject: environment.WEB_PUSH_SUBJECT!,
    };
const createPushHandlers = (environment: ApiEnvironment) => createPushNotificationUsecase(
  createPushSubscriptionRepository(environment.DB), createWebPushRepository(pushKeys(environment)), environment.WEB_PUSH_PUBLIC_KEY ?? null, systemClock,
);
export const createCalendarHandlers = (environment: ApiEnvironment) => createCalendarUsecase(
  createCalendarRepository(environment.DB), createPushSubscriptionRepository(environment.DB), createWebPushRepository(pushKeys(environment)),
  systemClock, cryptoIdGenerator, environment.WEB_PUSH_PUBLIC_KEY !== undefined,
);
export const createWorkConfirmationHandlers = (environment: ApiEnvironment) => createWorkConfirmationUsecase(
  createWorkConfirmationRepository(environment.DB), createPushSubscriptionRepository(environment.DB),
  createWebPushRepository(pushKeys(environment)), systemClock, cryptoIdGenerator, environment.WEB_PUSH_PUBLIC_KEY !== undefined,
);
export const createMonitoringHandlers = (environment: ApiEnvironment) => createMonitoringUsecase(
  createMonitoringRepository(environment.DB), createPushSubscriptionRepository(environment.DB), createWebPushRepository(pushKeys(environment)), systemClock,
  environment.WEB_PUSH_PUBLIC_KEY !== undefined,
  environment.MONITORED_RUNNER_IDS?.split(",").map((id) => id.trim()) ?? [],
);

const createStravaHandlers = (environment: ApiEnvironment) => {
  const configuration = { clientId: environment.STRAVA_CLIENT_ID!, clientSecret: environment.STRAVA_CLIENT_SECRET!, redirectUri: environment.STRAVA_REDIRECT_URI! };
  return createStravaUsecase(
    createStravaConnectionRepository(environment.DB, environment.STRAVA_TOKEN_KEY!), createStravaApiRepository(configuration),
    createStravaCaloriesRepository(environment.DB), new D1LifeConsoleRepository(environment.DB), configuration, systemClock, cryptoIdGenerator,
  );
};
const stravaCallbackSchema = z.object({ state: z.string().max(200), code: z.string().min(1).max(2000).optional(), scope: z.string().max(1000).optional(), error: z.string().max(200).optional() });

const businessEnabled = (env: ApiEnvironment) => env.BUSINESS_JOBS_ENABLED === "true" || (env.APP_ENV === "local" && env.BUSINESS_JOBS_ENABLED === undefined);
export const createBusinessHandlers = (env: ApiEnvironment) => createBusinessUsecase(createBusinessRepository(env.DB),
  new D1LifeConsoleRepository(env.DB), systemClock, cryptoIdGenerator, env.WEB_PUSH_PUBLIC_KEY === undefined ? null : createWebPushRepository(pushKeys(env)), createPushSubscriptionRepository(env.DB), businessEnabled(env));

const statusForError = (error: AppError): 400 | 401 | 403 | 404 | 409 | 412 | 429 | 500 | 502 => {
  switch (error.code) {
    case "validation_error":
      return 400;
    case "unauthorized":
      return 401;
    case "forbidden":
    case "invalid_lease":
      return 403;
    case "not_found":
      return 404;
    case "conflict":
      return 409;
    case "skipped_precondition":
      return 412;
    case "rate_limited":
      return 429;
    case "storage_error":
      return 500;
    case "upstream_error":
      return 502;
  }
};

const respond = <T>(context: Context<HonoEnvironment>, result: Result<T, AppError>) => {
  if (result.ok) return context.json({ data: result.value === undefined ? null : result.value });
  context.set("errorCode", result.error.code);
  return context.json({
    error: {
      code: result.error.code,
      message: result.error.message,
    },
  }, statusForError(result.error));
};

const runnerAuthentication = createMiddleware<HonoEnvironment>(async (context, next) => {
  const authorization = context.req.header("Authorization");
  const expectedToken = context.get("environment").RUNNER_TOKEN ?? (context.get("environment").APP_ENV === "local" ? "local-runner-token" : undefined);
  if (expectedToken === undefined || authorization !== `Bearer ${expectedToken}`) {
    return respond(context, err(appError.unauthorized()));
  }
  return next();
});

const parseWeightCsv = (csv: string): Result<ReadonlyArray<z.infer<typeof createWeightSchema>>, AppError> => {
  const lines = csv.trim().split(/\r?\n/u);
  const header = lines[0];
  if (header !== "date,weight_kg,ma7_kg,window_samples") {
    return err(appError.validation("CSV header は date,weight_kg,ma7_kg,window_samples である必要があります。"));
  }
  const weights = lines.slice(1).map((line) => {
    const [date, weightKg] = line.split(",");
    const parsed = weightCsvRowSchema.safeParse({ date, weightKg: Number(weightKg) });
    if (!parsed.success) return null;
    return {
      source: "csv" as const,
      sourceKey: parsed.data.date,
      weightKg: parsed.data.weightKg,
      occurredAt: `${parsed.data.date}T00:00:00+09:00`,
    };
  });
  if (weights.some((weight) => weight === null)) {
    return err(appError.validation("CSV に不正な日付または体重があります。"));
  }
  return { ok: true, value: weights.filter((weight) => weight !== null) };
};

const app = new Hono<HonoEnvironment>();

app.onError((error, context) => {
  if (error instanceof HTTPException) {
    context.set("errorCode", "http_error");
    return context.json({ error: { code: "http_error", message: "HTTP リクエストの処理に失敗しました。" } }, error.status);
  }
  context.set("errorCode", "internal_error");
  return context.json({
    error: {
      code: "internal_error",
      message: "予期しないエラーが発生しました。",
    },
  }, 500);
});

app.use("*", requestLogging);

app.use("/api/*", async (context, next) => {
  context.set("environment", parseApiEnvironment(context.env));
  await next();
});

app.use("/api/v1/runner/*", runnerAuthentication);

const stravaConfiguration = createMiddleware<HonoEnvironment>(async (context, next) => {
  context.header("Cache-Control", "no-store");
  context.header("Referrer-Policy", "no-referrer");
  const environment = context.get("environment");
  if (!context.req.path.endsWith("/strava/status") && environment.STRAVA_CLIENT_ID === undefined) return respond(context, err(appError.validation("Strava の接続設定がまだありません。")));
  if (!["GET", "HEAD"].includes(context.req.method) && context.req.header("Origin") !== new URL(environment.STRAVA_REDIRECT_URI!).origin) return respond(context, err(appError.forbidden("操作元の画面を確認できません。健康画面から操作してください。")));
  return next();
});

app.use("/api/v1/strava/*", stravaConfiguration);

app.use("/api/v1/share/:token/*", async (context, next) => {
  const expected = context.get("environment").HEALTH_SHARE_TOKEN;
  const token = context.req.param("token");
  context.header("Cache-Control", "no-store");
  context.header("Referrer-Policy", "no-referrer");
  if (!["GET", "HEAD"].includes(context.req.method) || expected === undefined || !/^[a-f0-9]{64}$/u.test(token) || !timingSafeEqual(Buffer.from(token), Buffer.from(expected))) {
    return respond(context, err(appError.notFound("共有リンクが無効です。")));
  }
  await next();
  // 写真を含め、共有を停止した後の再取得でキャッシュを使わせない。
  context.header("Cache-Control", "no-store");
  context.header("Referrer-Policy", "no-referrer");
  return;
});
app.use("/api/v1/share/:token/strava/*", stravaConfiguration);

const healthReadRoutes = new Hono<HonoEnvironment>()
  .get("/strava/status", async (context) => {
    const environment = context.get("environment");
    return environment.STRAVA_CLIENT_ID === undefined ? context.json({ data: { configured: false, athleteId: null } }) : respond(context, await createStravaHandlers(environment).status());
  })
  .get("/strava/activities", zValidator("query", stravaActivityQuerySchema), async (context) => respond(context, await createStravaHandlers(context.get("environment")).activities(context.req.valid("query"))))
  .get("/strava/calories", zValidator("query", stravaCaloriesQuerySchema), async (context) => respond(context, await createStravaHandlers(context.get("environment")).activityCalories(context.req.valid("query"))))
  .get("/strava/calories/sync-status", async (context) => respond(context, await createStravaHandlers(context.get("environment")).syncStatus()))
  .get("/nutrition", zValidator("query", mealPeriodQuerySchema), async (context) => {
    const period = context.req.valid("query");
    return respond(context, await createNutritionHandlers(context.get("environment")).list(period.from === undefined ? undefined : { from: period.from, to: period.to }));
  })
  .get("/meals", zValidator("query", mealPeriodQuerySchema), async (context) => {
    const period = context.req.valid("query");
    return respond(context, await createHandlers(context.get("environment")).listMeals(period.from === undefined ? undefined : { from: period.from, to: period.to }));
  })
  .get("/meal-gallery", zValidator("query", mealGalleryQuerySchema), async (context) => respond(context, await createHandlers(context.get("environment")).listMealGallery(context.req.valid("query").to)))
  .get("/meal-day-counts", zValidator("query", mealRangeQuerySchema), async (context) => {
    const period = context.req.valid("query");
    return respond(context, await createHandlers(context.get("environment")).listMealDayCounts(period));
  })
  .get("/meal-photos/:id/content", zValidator("param", identifierParameterSchema), zValidator("query", mealPhotoVariantQuerySchema), async (context) => {
    const result = await createHandlers(context.get("environment")).readMealPhoto(context.req.valid("param").id, context.req.valid("query").variant);
    if (!result.ok) return respond(context, result);
    return new Response(result.value.body, {
      headers: {
        "Cache-Control": "private, max-age=3600",
        "Content-Type": result.value.contentType,
        "ETag": result.value.etag,
      },
    });
  })
  .get("/weight-goal", async (context) => respond(context, await createHandlers(context.get("environment")).getWeightGoal()))
  .get("/calorie-baseline", async (context) => respond(context, await createHandlers(context.get("environment")).getCalorieBaseline()))
  .get("/weights", async (context) => respond(context, await createHandlers(context.get("environment")).listWeights()));
export type HealthReadApp = typeof healthReadRoutes;

app.route("/api/v1", healthReadRoutes);
app.route("/api/v1/share/:token", healthReadRoutes);

// 本人の Access ポリシーを通ったリクエストだけに事業データを返す。ローカルは Access を通らない。
const ownerBusiness = createMiddleware<HonoEnvironment>(async (context, next) => {
  context.header("Cache-Control", "no-store");
  if (context.req.header("Authorization") || (context.get("environment").APP_ENV !== "local" && !context.req.header("Cf-Access-Authenticated-User-Email"))) {
    return respond(context, err(appError.forbidden("本人用の画面から操作してください。")));
  }
  return next();
});
app.use("/api/v1/businesses/*", ownerBusiness);

const _routes = app
  .get("/api/v1/businesses", zValidator("query", businessQuerySchema), async (c) => respond(c, await createBusinessHandlers(c.get("environment")).workspace(c.req.valid("query").history)))
  .get("/api/v1/businesses/attention", async (c) => respond(c, await createBusinessHandlers(c.get("environment")).attention()))
  .post("/api/v1/businesses", zValidator("json", businessCommandSchema, (result, c) => {
    return result.success ? undefined : c.json({ error: { code: "validation_error", message: "入力項目・期間・数値を確認してください。" } }, 400);
  }), async (c) => respond(c, await createBusinessHandlers(c.get("environment")).execute(c.req.valid("json"))))
  .post("/api/v1/runner/businesses/report", zValidator("json", businessReportSchema), async (c) => respond(c, await createBusinessHandlers(c.get("environment")).report(c.req.valid("json"))))
  .get("/api/v1/health-share", (context) => {
    context.header("Cache-Control", "no-store");
    const token = context.get("environment").HEALTH_SHARE_TOKEN;
    return context.json({ data: token === undefined ? null : `/share/health/${token}` });
  })
  .post("/api/v1/strava/authorize", async (context) => {
    const environment = context.get("environment");
    const state = `${crypto.randomUUID()}.${Date.now()}`;
    await setSignedCookie(context, "strava_state", state, environment.STRAVA_TOKEN_KEY!, { httpOnly: true, secure: new URL(environment.STRAVA_REDIRECT_URI!).protocol === "https:", sameSite: "Lax", path: "/api/v1/strava", maxAge: 600 });
    return respond(context, createStravaHandlers(environment).authorizationUrl(state));
  })
  .get("/api/v1/strava/callback", async (context) => {
    const environment = context.get("environment");
    const expected = await getSignedCookie(context, environment.STRAVA_TOKEN_KEY!, "strava_state");
    deleteCookie(context, "strava_state", { path: "/api/v1/strava" });
    const input = stravaCallbackSchema.safeParse(context.req.query());
    const returnUrl = new URL("/health", environment.STRAVA_REDIRECT_URI!);
    const fail = () => {
      returnUrl.searchParams.set("strava", "error");
      return context.redirect(returnUrl.toString(), 303);
    };
    if (!input.success || typeof expected !== "string" || input.data.state !== expected || Date.now() - Number(expected.split(".")[1]) > 600_000) return fail();
    if (input.data.error !== undefined || input.data.code === undefined || input.data.scope === undefined) return fail();
    const connected = await createStravaHandlers(environment).connect(input.data.code, input.data.scope);
    if (!connected.ok) return fail();
    returnUrl.searchParams.set("strava", "connected");
    return context.redirect(returnUrl.toString(), 303);
  })
  .post("/api/v1/strava/sync", zValidator("json", stravaCaloriesQuerySchema), async (context) => respond(context, await createStravaHandlers(context.get("environment")).requestSync(context.req.valid("json"))))
  .post("/api/v1/runner/strava/calories/plan", zValidator("json", stravaCaloriesPlanSchema), async (context) => respond(context, await createStravaHandlers(context.get("environment")).planCalories(context.req.valid("json"))))
  .delete("/api/v1/strava/connection", async (context) => respond(context, await createStravaHandlers(context.get("environment")).disconnect()))
  .post("/api/v1/runner/strava/calories/reconcile", zValidator("json", stravaCaloriesReconcileSchema), async (context) => respond(context, await createStravaHandlers(context.get("environment")).reconcileCalories(context.req.valid("json"))))
  .post("/api/v1/runner/strava/calories/fetch", zValidator("json", stravaCaloriesFetchSchema), async (context) => respond(context, await createStravaHandlers(context.get("environment")).fetchCalories(context.req.valid("json"))))
  .put("/api/v1/nutrition/:id/calories", zValidator("param", identifierParameterSchema), zValidator("json", saveMealCaloriesSchema), async (context) => {
    return respond(context, await createNutritionHandlers(context.get("environment")).saveManualCalories(context.req.valid("param").id, context.req.valid("json").caloriesKcal));
  })
  .post("/api/v1/nutrition/analyze", zValidator("json", nutritionAnalysisPayloadSchema), async (context) => respond(context, await createNutritionHandlers(context.get("environment")).generate(context.req.valid("json"))))
  .get("/api/v1/runner/nutrition/candidates", zValidator("query", nutritionAnalysisPayloadSchema), async (context) => respond(context, await createNutritionHandlers(context.get("environment")).candidates(context.req.valid("query"))))
  .post("/api/v1/runner/nutrition/estimates", zValidator("json", saveNutritionEstimateSchema), async (context) => respond(context, await createNutritionHandlers(context.get("environment")).save(context.req.valid("json"))))
  .get("/api/v1/runner/meal-photos/:id/content", zValidator("param", identifierParameterSchema), async (context) => {
    const photo = await createHandlers(context.get("environment")).readMealPhoto(context.req.valid("param").id);
    if (!photo.ok) return respond(context, photo);
    return new Response(photo.value.body, { headers: { "Content-Type": photo.value.contentType, "Cache-Control": "no-store" } });
  })
  .post("/api/v1/runner/monitoring/register", zValidator("json", registerMonitorsSchema), async (context) => respond(context, await createMonitoringHandlers(context.get("environment")).register(context.req.valid("json"))))
  .post("/api/v1/runner/monitoring/observations", zValidator("json", reportMonitoringSchema), async (context) => {
    const input = context.req.valid("json");
    return respond(context, await createMonitoringHandlers(context.get("environment")).record(input.observation, input.historical));
  })
  .get("/api/v1/monitoring", async (context) => respond(context, await createMonitoringHandlers(context.get("environment")).summary()))
  .get("/api/v1/monitoring/history", zValidator("query", monitoringHistoryQuerySchema), async (context) => {
    const input = context.req.valid("query");
    return respond(context, await createMonitoringHandlers(context.get("environment")).history(input.targetId, input.before));
  })
  .get("/api/v1/push/configuration", (context) => respond(context, createPushHandlers(context.get("environment")).configuration()))
  .post("/api/v1/push/subscription/status", zValidator("json", pushEndpointInputSchema), async (context) => respond(context, await createPushHandlers(context.get("environment")).status(context.req.valid("json").endpoint)))
  .put("/api/v1/push/subscription", zValidator("json", pushSubscriptionSchema), async (context) => respond(context, await createPushHandlers(context.get("environment")).subscribe(context.req.valid("json"))))
  .delete("/api/v1/push/subscription", zValidator("json", pushEndpointInputSchema), async (context) => respond(context, await createPushHandlers(context.get("environment")).unsubscribe(context.req.valid("json").endpoint)))
  .post("/api/v1/push/test", zValidator("json", pushEndpointInputSchema), async (context) => respond(context, await createPushHandlers(context.get("environment")).sendTest(context.req.valid("json").endpoint)))
  .get("/api/v1/reply-drafts", async (context) => respond(context, await createHandlers(context.get("environment")).listReplyDrafts()))
  .post("/api/v1/reply-drafts/generate", zValidator("json", createReplyDraftsSchema), async (context) => respond(
    context, await createHandlers(context.get("environment")).generateReplyDrafts(context.req.valid("json")),
  ))
  .patch("/api/v1/reply-drafts/:id", zValidator("param", identifierParameterSchema), zValidator("json", editReplyDraftSchema), async (context) => respond(
    context, await createHandlers(context.get("environment")).editReplyDraft(context.req.valid("param").id, context.req.valid("json")),
  ))
  .get("/api/v1/runner/reply-candidates", zValidator("query", createReplyDraftsSchema), async (context) => respond(
    context, await createHandlers(context.get("environment")).replyCandidates(context.req.valid("query")),
  ))
  .post("/api/v1/runner/reply-drafts", zValidator("json", saveReplyDraftSchema), async (context) => respond(
    context, await createHandlers(context.get("environment")).saveReplyDraft(context.req.valid("json")),
  ))
  .get("/api/v1/health", (context) => context.json({ data: { status: "ok" as const } }))
  .get("/api/v1/dashboard", async (context) => respond(context, await createHandlers(context.get("environment")).dashboard()))
  .get("/api/v1/calendar", zValidator("query", calendarRangeSchema), async (context) => respond(context, await createCalendarHandlers(context.get("environment")).list(context.req.valid("query"))))
  .put("/api/v1/calendar/settings", zValidator("json", collectionSettingsSchema), async (context) => respond(context, await createCalendarHandlers(context.get("environment")).saveSettings(context.req.valid("json"))))
  .patch("/api/v1/calendar/events/:id", zValidator("param", identifierParameterSchema), zValidator("json", updateCalendarEventSchema), async (context) => respond(context, await createCalendarHandlers(context.get("environment")).updateEvent(context.req.valid("param").id, context.req.valid("json"))))
  .post("/api/v1/calendar/events/:id/preparation", zValidator("param", identifierParameterSchema), async (context) => respond(context, await createCalendarHandlers(context.get("environment")).createPreparation(context.req.valid("param").id)))
  .get("/api/v1/shopping", async (context) => respond(context, await createShoppingHandlers(context.get("environment")).list()))
  .post("/api/v1/shopping/places", zValidator("json", shoppingNameSchema), async (context) => respond(context, await createShoppingHandlers(context.get("environment")).createPlace(context.req.valid("json"))))
  .patch("/api/v1/shopping/places/:id", zValidator("param", identifierParameterSchema), zValidator("json", shoppingNameSchema), async (context) => respond(context, await createShoppingHandlers(context.get("environment")).renamePlace(context.req.valid("param").id, context.req.valid("json"))))
  .post("/api/v1/shopping/places/:id/items", zValidator("param", identifierParameterSchema), zValidator("json", shoppingNameSchema), async (context) => respond(context, await createShoppingHandlers(context.get("environment")).createItem(context.req.valid("param").id, context.req.valid("json"))))
  .patch("/api/v1/shopping/items/:id", zValidator("param", identifierParameterSchema), zValidator("json", updateShoppingItemSchema), async (context) => respond(context, await createShoppingHandlers(context.get("environment")).updateItem(context.req.valid("param").id, context.req.valid("json"))))
  .delete("/api/v1/shopping/items/:id", zValidator("param", identifierParameterSchema), async (context) => respond(context, await createShoppingHandlers(context.get("environment")).deleteItem(context.req.valid("param").id)))
  .put("/api/v1/shopping/items/:id/places/:placeId", zValidator("param", shoppingLinkParameters), zValidator("json", shoppingLinkSchema), async (context) => {
    const { id, placeId } = context.req.valid("param");
    return respond(context, await createShoppingHandlers(context.get("environment")).setPlace(id, placeId, context.req.valid("json").linked));
  })
  .get("/api/v1/tasks", async (context) => respond(context, await createHandlers(context.get("environment")).listTasks()))
  .get("/api/v1/work-confirmations", async (context) => respond(context, await createWorkConfirmationHandlers(context.get("environment")).list()))
  .post("/api/v1/work-confirmations/:id/complete", zValidator("param", identifierParameterSchema), async (context) => respond(
    context, await createWorkConfirmationHandlers(context.get("environment")).complete(context.req.valid("param").id),
  ))
  .post("/api/v1/runner/work-confirmations/import", zValidator("json", importWorkConfirmationsSchema), async (context) => {
    const handlers = createWorkConfirmationHandlers(context.get("environment"));
    const result = await handlers.import(context.req.valid("json"));
    if (!result.ok) return respond(context, result);
    context.executionCtx.waitUntil(handlers.deliverNotifications().then((delivery) => {
      if (!delivery.ok) context.get("logger").error({ event: "work_confirmation_delivery_failed", errorCode: delivery.error.code });
    }));
    return respond(context, result);
  })
  .post("/api/v1/tasks", zValidator("json", createTaskSchema), async (context) => {
    return respond(context, await createHandlers(context.get("environment")).createTask(context.req.valid("json")));
  })
  .patch("/api/v1/tasks/:id", zValidator("param", identifierParameterSchema), zValidator("json", updateTaskSchema), async (context) => {
    return respond(context, await createHandlers(context.get("environment")).updateTask(
      context.req.valid("param").id,
      context.req.valid("json"),
    ));
  })
  .get("/api/v1/conversations", zValidator("query", listConversationsQuerySchema), async (context) => respond(
    context,
    await createHandlers(context.get("environment")).listConversations(context.req.valid("query")),
  ))
  .post("/api/v1/conversations/:id/classification", zValidator("param", identifierParameterSchema), zValidator("json", classifyConversationSchema), async (context) => {
    return respond(context, await createHandlers(context.get("environment")).classifyConversation(
      context.req.valid("param").id,
      context.req.valid("json").classification,
    ));
  })
  .post("/api/v1/conversations/:id/replies", zValidator("param", identifierParameterSchema), zValidator("json", createConversationReplySchema), async (context) => {
    return respond(context, await createHandlers(context.get("environment")).createConversationReplyJob(
      context.req.valid("param").id,
      context.req.valid("json"),
    ));
  })
  .post("/api/v1/conversations/:id/tasks", zValidator("param", identifierParameterSchema), async (context) => {
    return respond(context, await createHandlers(context.get("environment")).createTaskFromConversation(context.req.valid("param").id));
  })
  .post("/api/v1/connectors/sync", zValidator("json", createConnectorSyncSchema), async (context) => {
    return respond(context, await createHandlers(context.get("environment")).createConnectorSyncJob(context.req.valid("json")));
  })
  .post("/api/v1/meal-photos/upload", zValidator("json", createMealUploadSchema), async (context) => {
    const input = context.req.valid("json");
    return respond(context, await createHandlers(context.get("environment")).createMealPhotoUpload(
      input.clientId,
      input.contentType,
    ));
  })
  .post("/api/v1/meal-photos/:id/blur/upload", zValidator("param", identifierParameterSchema), zValidator("json", createMealBlurUploadSchema), async (context) =>
    respond(context, await createHandlers(context.get("environment")).createMealPhotoBlurUpload(context.req.valid("param").id, context.req.valid("json").contentType)))
  .post("/api/v1/meal-photos/:id/blur/complete", zValidator("param", identifierParameterSchema), async (context) =>
    respond(context, await createHandlers(context.get("environment")).confirmMealPhotoUploaded(context.req.valid("param").id, "blurred")))
  .put("/api/v1/meal-photos/:id/content", zValidator("param", identifierParameterSchema), zValidator("query", photoUploadQuerySchema), async (context) => {
    const body = context.req.raw.body;
    const contentType = context.req.header("Content-Type");
    if (body === null || contentType === undefined) return respond(context, err(appError.validation("写真データがありません。")));
    return respond(context, await createHandlers(context.get("environment")).uploadMealPhoto(
      context.req.valid("param").id,
      context.req.valid("query").token,
      contentType,
      body,
      context.req.valid("query").variant,
    ));
  })
  .post("/api/v1/meals", zValidator("json", createMealSchema), async (context) => {
    const input = context.req.valid("json");
    const handlers = createHandlers(context.get("environment"));
    for (const photoId of input.photoId === null ? [] : [input.photoId, ...input.additionalPhotoIds]) {
      const confirmed = await handlers.confirmMealPhotoUploaded(photoId);
      if (!confirmed.ok) return respond(context, confirmed);
    }
    return respond(context, await handlers.createMeal(input));
  })
  .put("/api/v1/meals/:id", zValidator("param", identifierParameterSchema), zValidator("json", updateMealSchema), async (context) => {
    const handlers = createHandlers(context.get("environment"));
    const input = context.req.valid("json");
    for (const photoId of input.photoId === null ? [] : [input.photoId, ...input.additionalPhotoIds]) {
      const confirmed = await handlers.confirmMealPhotoUploaded(photoId);
      if (!confirmed.ok) return respond(context, confirmed);
    }
    return respond(context, await handlers.updateMeal(context.req.valid("param").id, input));
  })
  .delete("/api/v1/meals/:id", zValidator("param", identifierParameterSchema), async (context) => respond(context, await createHandlers(context.get("environment")).deleteMeal(context.req.valid("param").id)))
  .post("/api/v1/meals/:id/restore", zValidator("param", identifierParameterSchema), async (context) => respond(context, await createHandlers(context.get("environment")).restoreMeal(context.req.valid("param").id)))
  .put("/api/v1/weight-goal", zValidator("json", weightGoalSchema.nullable()), async (context) => respond(context, await createHandlers(context.get("environment")).saveWeightGoal(context.req.valid("json"))))
  .put("/api/v1/calorie-baseline", zValidator("json", calorieBaselineSchema.nullable()), async (context) => respond(context, await createHandlers(context.get("environment")).saveCalorieBaseline(context.req.valid("json"))))
  .post("/api/v1/weights", zValidator("json", createWeightSchema), async (context) => {
    return respond(context, await createHandlers(context.get("environment")).createWeight(context.req.valid("json")));
  })
  .get("/api/v1/abstinence", async (context) => respond(context, await createHandlers(context.get("environment")).abstinence()))
  .put("/api/v1/abstinence/goal", zValidator("json", abstinenceGoalSchema.nullable()), async (context) => respond(context, await createHandlers(context.get("environment")).saveAbstinenceGoal(context.req.valid("json"))))
  .post("/api/v1/abstinence/events", zValidator("json", abstinenceEventSchema), async (context) => respond(context, await createHandlers(context.get("environment")).createAbstinenceEvent(context.req.valid("json"))))
  .post("/api/v1/weights/import", async (context) => {
    const parsed = parseWeightCsv(await context.req.text());
    if (!parsed.ok) return respond(context, parsed);
    return respond(context, await createHandlers(context.get("environment")).importWeights(parsed.value));
  })
  .get("/api/v1/finance/summary", async (context) => respond(context, await createHandlers(context.get("environment")).financeSummary()))
  .post("/api/v1/finance/transactions", zValidator("json", createFinanceTransactionSchema), async (context) => {
    return respond(context, await createHandlers(context.get("environment")).createFinanceTransaction(context.req.valid("json")));
  })
  .post("/api/v1/finance/adjustments", zValidator("json", createFinanceAdjustmentSchema), async (context) => {
    return respond(context, await createHandlers(context.get("environment")).createFinanceAdjustment(context.req.valid("json")));
  })
  .post("/api/v1/finance/asset-balances", zValidator("json", createAssetBalanceSchema), async (context) => {
    return respond(context, await createHandlers(context.get("environment")).createAssetBalance(context.req.valid("json")));
  })
  .post("/api/v1/notes", zValidator("json", createNoteSchema), async (context) => {
    const input = context.req.valid("json");
    return respond(context, await createHandlers(context.get("environment")).createNote(input.body, input.occurredAt));
  })
  .get("/api/v1/repositories", async (context) => respond(context, await createHandlers(context.get("environment")).listRepositories()))
  .post("/api/v1/repositories/sync", async (context) => respond(context, await createHandlers(context.get("environment")).createRepositorySyncJob()))
  .post("/api/v1/repositories", zValidator("json", createRepositorySchema), async (context) => {
    const input = context.req.valid("json");
    return respond(context, await createHandlers(context.get("environment")).createRepository(input.name, input.localPath));
  })
  .post("/api/v1/tasks/:id/repositories", zValidator("param", identifierParameterSchema), zValidator("json", assignRepositorySchema), async (context) => {
    const input = context.req.valid("json");
    return respond(context, await createHandlers(context.get("environment")).assignRepository(
      context.req.valid("param").id,
      input.repositoryId,
      input.role,
    ));
  })
  .get("/api/v1/source-repository-mappings", async (context) => respond(context, await createHandlers(context.get("environment")).listSourceRepositoryMappings()))
  .put("/api/v1/source-repository-mappings", zValidator("json", upsertSourceRepositoryMappingSchema), async (context) => {
    return respond(context, await createHandlers(context.get("environment")).upsertSourceRepositoryMapping(context.req.valid("json")));
  })
  .post("/api/v1/tasks/:id/agent-jobs", ownerBusiness, zValidator("param", identifierParameterSchema), zValidator("json", createAgentJobSchema.omit({ taskId: true })), async (context) => {
    if (context.req.valid("json").brief && !businessEnabled(context.get("environment"))) return respond(context, err(appError.skippedPrecondition("事業ジョブは停止中です。")));
    return respond(context, await createHandlers(context.get("environment")).createAgentJob({
      ...context.req.valid("json"),
      taskId: context.req.valid("param").id,
    }));
  })
  .post("/api/v1/tasks/:id/promotions", zValidator("param", identifierParameterSchema), zValidator("json", promoteTaskSchema), async (context) => {
    const input = context.req.valid("json");
    return respond(context, await createHandlers(context.get("environment")).createPromotionJob(
      context.req.valid("param").id,
      input.repositoryId,
      input.target,
    ));
  })
  .get("/api/v1/agent-questions", async (context) => respond(context, await createAgentQuestionHandlers(context.get("environment")).listPending()))
  .post("/api/v1/agent-questions/:id/answer", zValidator("param", identifierParameterSchema), zValidator("json", answerAgentQuestionSchema), async (context) => {
    return respond(context, await createAgentQuestionHandlers(context.get("environment")).answer(context.req.valid("param").id, context.req.valid("json").answer));
  })
  .post("/api/v1/job-reports/:id/:token/progress", zValidator("param", jobReportParameterSchema), zValidator("json", z.object({ summary: z.string().trim().min(1).max(240) })), async (c) => {
    const { id, token } = c.req.valid("param");
    return respond(c, await createBusinessHandlers(c.get("environment")).progress(id, token, c.req.valid("json").summary));
  })
  .post("/api/v1/job-reports/:id/:token/questions", zValidator("param", jobReportParameterSchema), zValidator("json", createAgentQuestionSchema), async (context) => {
    const { id, token } = context.req.valid("param");
    return respond(context, await createAgentQuestionHandlers(context.get("environment")).create(id, token, context.req.valid("json").question));
  })
  .get("/api/v1/job-reports/:id/:token/questions/:questionId", zValidator("param", jobReportParameterSchema.extend({ questionId: z.uuid() })), async (context) => {
    const { id, token, questionId } = context.req.valid("param");
    return respond(context, await createAgentQuestionHandlers(context.get("environment")).get(questionId, id, token));
  })
  .get("/api/v1/jobs", async (context) => respond(context, await createHandlers(context.get("environment")).listJobs()))
  .post("/api/v1/jobs/:id/cancel", zValidator("param", identifierParameterSchema), async (context) => {
    return respond(context, await createHandlers(context.get("environment")).cancelJob(context.req.valid("param").id));
  })
  .post("/api/v1/job-reports/:id/:token", zValidator("param", jobReportParameterSchema), zValidator("json", agentReportSchema), async (context) => {
    const parameters = context.req.valid("param");
    return respond(context, await createHandlers(context.get("environment")).reportJob(
      parameters.id,
      parameters.token,
      context.req.valid("json"),
    ));
  })
  .post("/api/v1/schedules", zValidator("json", createScheduleSchema), async (context) => {
    return respond(context, await createHandlers(context.get("environment")).createSchedule(context.req.valid("json")));
  })
  .get("/api/v1/connector-schedules", async (context) => respond(context, await createConnectorScheduleHandlers(context.get("environment")).list()))
  .post("/api/v1/connector-schedules", zValidator("json", createConnectorScheduleSchema), async (context) => respond(context, await createConnectorScheduleHandlers(context.get("environment")).create(context.req.valid("json"))))
  .patch("/api/v1/connector-schedules/:id", zValidator("param", identifierParameterSchema), zValidator("json", updateConnectorScheduleSchema), async (context) => respond(context, await createConnectorScheduleHandlers(context.get("environment")).update(context.req.valid("param").id, context.req.valid("json"))))
  .get("/api/v1/runner/weights/export", async (context) => respond(context, await createHandlers(context.get("environment")).listWeightsForExport()))
  .get("/api/v1/runner/runners", async (context) => respond(context, await createHandlers(context.get("environment")).listRunners()))
  .post("/api/v1/runner/register", zValidator("json", registerRunnerSchema), async (context) => {
    return respond(context, await createHandlers(context.get("environment")).registerRunner(context.req.valid("json")));
  })
  .post("/api/v1/runner/heartbeat", zValidator("json", runnerHeartbeatSchema), async (context) => {
    const input = context.req.valid("json");
    return respond(context, await createHandlers(context.get("environment")).heartbeatRunner(input.runnerId, input.orcaStatus));
  })
  .post("/api/v1/runner/repositories/sync", zValidator("json", syncRepositoriesSchema), async (context) => {
    return respond(context, await createHandlers(context.get("environment")).syncRepositories(context.req.valid("json")));
  })
  .post("/api/v1/runner/jobs/claim", zValidator("json", claimJobSchema), async (context) => {
    return respond(context, await createHandlers(context.get("environment")).claimJob(context.req.valid("json").runnerId, context.req.valid("json").business));
  })
  .post("/api/v1/runner/jobs/:id/heartbeat", zValidator("param", identifierParameterSchema), zValidator("json", jobHeartbeatSchema), async (context) => {
    return respond(context, await createHandlers(context.get("environment")).heartbeatJob(
      context.req.valid("param").id,
      context.req.valid("json"),
    ));
  })
  .post("/api/v1/runner/jobs/:id/complete", zValidator("param", identifierParameterSchema), zValidator("json", completeJobSchema), async (context) => {
    return respond(context, await createHandlers(context.get("environment")).completeJob(
      context.req.valid("param").id,
      context.req.valid("json"),
    ));
  })
  .get("/api/v1/runner/jobs/:id/lease/:token", async (context) => {
    return respond(context, await createHandlers(context.get("environment")).validateLease(
      context.req.param("id"),
      context.req.param("token"),
    ));
  })
  .get("/api/v1/runner/agent-context", zValidator("query", agentContextQuerySchema), async (context) => {
    const query = context.req.valid("query");
    return respond(context, await createHandlers(context.get("environment")).getAgentJobContext(query.taskId, query.repositoryId));
  })
  .post("/api/v1/runner/conversations/import", zValidator("json", importConversationsSchema), async (context) => {
    return respond(context, await createHandlers(context.get("environment")).importConversations(context.req.valid("json")));
  });

export type AppType = typeof _routes;
export { app, createHandlers };
