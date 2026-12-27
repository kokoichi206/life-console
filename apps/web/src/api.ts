import type { AppType, HealthReadApp } from "@life-console/api";
import type { BusinessAttention, BusinessCommand, BusinessWorkspace, CreateAgentJobInput } from "@life-console/contracts";
import type { CalendarRange, CollectionCalendar, CollectionSettings, UpdateCalendarEvent } from "@life-console/contracts";
import type { AgentQuestion } from "@life-console/contracts";
import type { WorkConfirmations } from "@life-console/contracts";
import type { ConnectorScheduleStatus, CreateConnectorScheduleInput, UpdateConnectorScheduleInput } from "@life-console/contracts";
import type { ShoppingList, UpdateShoppingItemInput } from "@life-console/contracts";
import type { AbstinenceEventInput, AbstinenceGoalInput, AbstinenceOverview, CalorieBaseline, MealDayCount, MealGalleryPage, MealNutrition, NutritionAnalysisPayload } from "@life-console/contracts";
import type { StravaActivityCalories, StravaActivityPage, StravaCaloriesSyncStatus, StravaStatus, MonitorHistory, MonitoringSummary } from "@life-console/contracts";
import type {
  UpdateMealInput,
  PushConfiguration,
  PushSubscriptionInput,
  Conversation,
  CreateConnectorSyncInput,
  CreateReplyDraftsInput,
  EditReplyDraftInput,
  ReplyDraft,
  Dashboard,
  FinanceSummary,
  Job,
  ListConversationsInput,
  Meal,
  Repository,
  SourceRepositoryMapping,
  Task,
  WeightPoint,
  WeightGoal,
} from "@life-console/contracts";
import { hc } from "hono/client";

const client = hc<AppType>("/");

type ErrorPayload = {
  readonly error: {
    readonly code: string;
    readonly message: string;
  };
};

type HttpResponse = {
  readonly headers: Headers;
  readonly redirected: boolean;
  readonly status: number;
  json(): Promise<unknown>;
};

const ensureJsonResponse = (response: HttpResponse): void => {
  const contentType = response.headers.get("Content-Type");
  if (response.redirected || (response.status >= 300 && response.status < 400)) {
    throw new Error("Cloudflare Access のセッションが切れています。再ログインしてください。");
  }
  if (contentType === null || !contentType.includes("application/json")) {
    throw new Error("API が JSON 以外を返しました。Cloudflare Access の状態を確認してください。");
  }
};

const unwrap = async <T>(response: HttpResponse): Promise<T> => {
  ensureJsonResponse(response);
  const payload = await response.json() as { readonly data?: T } | ErrorPayload;
  if ("error" in payload) throw new Error(payload.error.message);
  if (!("data" in payload)) throw new Error("API response に data がありません。");
  return payload.data as T;
};

export const createHealthReadApi = (baseUrl: string) => {
  const readClient = hc<HealthReadApp>(baseUrl);
  return {
    stravaStatus: async () => unwrap<StravaStatus>(await readClient.strava.status.$get()),
    stravaActivities: async (from: string, to: string, page: number, signal: AbortSignal) => unwrap<StravaActivityPage>(await readClient.strava.activities.$get({ query: { from, to, page: String(page) } }, { init: { signal } })),
    stravaCaloriesSyncStatus: async () => unwrap<StravaCaloriesSyncStatus>(await readClient.strava.calories["sync-status"].$get()),
    stravaCalories: async (from: string, to: string, signal: AbortSignal) => unwrap<ReadonlyArray<StravaActivityCalories>>(await readClient.strava.calories.$get({ query: { from, to } }, { init: { signal } })),
    mealsForPeriod: async (from: string, to: string) => unwrap<ReadonlyArray<Meal>>(await readClient.meals.$get({ query: { from, to } })),
    mealGallery: async (to: string) => unwrap<MealGalleryPage>(await readClient["meal-gallery"].$get({ query: { to } })),
    mealDayCounts: async (from: string, to: string) => unwrap<ReadonlyArray<MealDayCount>>(await readClient["meal-day-counts"].$get({ query: { from, to } })),
    nutrition: async (from: string, to: string) => unwrap<ReadonlyArray<MealNutrition>>(await readClient.nutrition.$get({ query: { from, to } })),
    meals: async () => unwrap<ReadonlyArray<Meal>>(await readClient.meals.$get({ query: {} })),
    weightGoal: async () => unwrap<WeightGoal | null>(await readClient["weight-goal"].$get()),
    calorieBaseline: async () => unwrap<CalorieBaseline | null>(await readClient["calorie-baseline"].$get()),
    weights: async () => unwrap<ReadonlyArray<WeightPoint>>(await readClient.weights.$get()),
    mealPhotoUrl: (photoId: string, backgroundBlur = false) => `${baseUrl}/meal-photos/${encodeURIComponent(photoId)}/content${backgroundBlur ? "?variant=blurred" : ""}`,
  };
};

export const api = {
  businesses: async (history: "all" | "summary") => unwrap<BusinessWorkspace>(await client.api.v1.businesses.$get({ query: { history } })),
  businessAttention: async () => unwrap<BusinessAttention[]>(await client.api.v1.businesses.attention.$get()),
  businessCommand: async (input: BusinessCommand) => unwrap<{ id: string } | null>(await client.api.v1.businesses.$post({ json: input })),
  collectionCalendar: async (range: CalendarRange) => unwrap<CollectionCalendar>(await client.api.v1.calendar.$get({ query: range })),
  saveCollectionSettings: async (input: CollectionSettings) => unwrap<null>(await client.api.v1.calendar.settings.$put({ json: input })),
  updateCalendarEvent: async (id: string, input: UpdateCalendarEvent) => unwrap<null>(await client.api.v1.calendar.events[":id"].$patch({ param: { id }, json: input })),
  addCalendarPreparation: async (id: string) => unwrap<null>(await client.api.v1.calendar.events[":id"].preparation.$post({ param: { id } })),
  ...createHealthReadApi("/api/v1"),
  healthShare: async () => unwrap<string | null>(await client.api.v1["health-share"].$get()),
  agentQuestions: async () => unwrap<ReadonlyArray<AgentQuestion>>(await client.api.v1["agent-questions"].$get()),
  workConfirmations: async () => unwrap<WorkConfirmations>(await client.api.v1["work-confirmations"].$get()),
  completeWorkConfirmation: async (id: string) => unwrap<null>(await client.api.v1["work-confirmations"][":id"].complete.$post({ param: { id } })),
  answerAgentQuestion: async (id: string, answer: string) => unwrap<null>(await client.api.v1["agent-questions"][":id"].answer.$post({ param: { id }, json: { answer } })),
  connectorSchedules: async () => unwrap<ReadonlyArray<ConnectorScheduleStatus>>(await client.api.v1["connector-schedules"].$get()),
  createConnectorSchedule: async (input: CreateConnectorScheduleInput) => unwrap<null>(await client.api.v1["connector-schedules"].$post({ json: input })),
  updateConnectorSchedule: async (id: string, input: UpdateConnectorScheduleInput) => unwrap<null>(await client.api.v1["connector-schedules"][":id"].$patch({ param: { id }, json: input })),
  shopping: async () => unwrap<ShoppingList>(await client.api.v1.shopping.$get()),
  createShoppingPlace: async (name: string) => unwrap<null>(await client.api.v1.shopping.places.$post({ json: { name } })),
  renameShoppingPlace: async (id: string, name: string) => unwrap<null>(await client.api.v1.shopping.places[":id"].$patch({ param: { id }, json: { name } })),
  createShoppingItem: async (placeId: string, name: string) => unwrap<null>(await client.api.v1.shopping.places[":id"].items.$post({ param: { id: placeId }, json: { name } })),
  updateShoppingItem: async (id: string, input: UpdateShoppingItemInput) => unwrap<null>(await client.api.v1.shopping.items[":id"].$patch({ param: { id }, json: input })),
  deleteShoppingItem: async (id: string) => unwrap<null>(await client.api.v1.shopping.items[":id"].$delete({ param: { id } })),
  setShoppingPlace: async (id: string, placeId: string, linked: boolean) => unwrap<null>(await client.api.v1.shopping.items[":id"].places[":placeId"].$put({ param: { id, placeId }, json: { linked } })),
  authorizeStrava: async () => unwrap<string>(await client.api.v1.strava.authorize.$post()),
  disconnectStrava: async () => unwrap<null>(await client.api.v1.strava.connection.$delete()),
  syncStrava: async (period: { from: string; to: string }) => unwrap<void>(await client.api.v1.strava.sync.$post({ json: period })),
  saveMealCalories: async (input: { readonly mealId: string; readonly caloriesKcal: number }) => unwrap<void>(await client.api.v1.nutrition[":id"].calories.$put({ param: { id: input.mealId }, json: { caloriesKcal: input.caloriesKcal } })),
  analyzeNutrition: async (input: NutritionAnalysisPayload) => unwrap<Job>(await client.api.v1.nutrition.analyze.$post({ json: input })),
  monitoring: async () => unwrap<MonitoringSummary>(await client.api.v1.monitoring.$get()),
  monitoringHistory: async (targetId?: string, before?: number) => unwrap<MonitorHistory[]>(await client.api.v1.monitoring.history.$get({ query: {
    ...(targetId === undefined ? {} : { targetId }), ...(before === undefined ? {} : { before: String(before) }),
  } })),
  pushConfiguration: async () => unwrap<PushConfiguration>(await client.api.v1.push.configuration.$get()),
  pushSubscriptionStatus: async (endpoint: string) => unwrap<{ readonly registered: boolean }>(await client.api.v1.push.subscription.status.$post({ json: { endpoint } })),
  subscribePush: async (input: PushSubscriptionInput) => unwrap<null>(await client.api.v1.push.subscription.$put({ json: input })),
  unsubscribePush: async (endpoint: string) => unwrap<null>(await client.api.v1.push.subscription.$delete({ json: { endpoint } })),
  testPush: async (endpoint: string) => unwrap<null>(await client.api.v1.push.test.$post({ json: { endpoint } })),
  replyDrafts: async () => unwrap<ReadonlyArray<ReplyDraft>>(await client.api.v1["reply-drafts"].$get()),
  generateReplyDrafts: async (input: CreateReplyDraftsInput) => unwrap<Job>(await client.api.v1["reply-drafts"].generate.$post({ json: input })),
  editReplyDraft: async (id: string, input: EditReplyDraftInput) => unwrap<null>(await client.api.v1["reply-drafts"][":id"].$patch({ param: { id }, json: input })),
  dashboard: async () => unwrap<Dashboard>(await client.api.v1.dashboard.$get()),
  tasks: async () => unwrap<ReadonlyArray<Task>>(await client.api.v1.tasks.$get()),
  createTask: async (input: Parameters<typeof client.api.v1.tasks.$post>[0]["json"]) => unwrap<Task>(await client.api.v1.tasks.$post({ json: input })),
  updateTask: async (id: string, input: Parameters<typeof client.api.v1.tasks[":id"]["$patch"]>[0]["json"]) => unwrap<Task>(await client.api.v1.tasks[":id"].$patch({ param: { id }, json: input })),
  conversations: async (input: ListConversationsInput) => unwrap<ReadonlyArray<Conversation>>(await client.api.v1.conversations.$get({ query: input })),
  classifyConversation: async (id: string, classification: "task_candidate" | "reference" | "no_action") => unwrap<null>(await client.api.v1.conversations[":id"].classification.$post({
    param: { id },
    json: { classification },
  })),
  createTaskFromConversation: async (id: string) => unwrap<Task>(await client.api.v1.conversations[":id"].tasks.$post({ param: { id } })),
  replyConversation: async (id: string, body: string) => unwrap<Job>(await client.api.v1.conversations[":id"].replies.$post({
    param: { id },
    json: { body },
  })),
  syncConnector: async (connector: CreateConnectorSyncInput["connector"]) => unwrap<Job>(await client.api.v1.connectors.sync.$post({
    json: { connector },
  })),
  createMealUpload: async (input: { readonly clientId: string; readonly contentType: "image/jpeg" | "image/png" | "image/webp" }) => unwrap<{ readonly photoId: string; readonly uploadUrl: string; readonly expiresAt: string; readonly requiredHeaders: Readonly<Record<string, string>> }>(await client.api.v1["meal-photos"].upload.$post({ json: input })),
  createMeal: async (input: Parameters<typeof client.api.v1.meals.$post>[0]["json"]) => unwrap<Meal>(await client.api.v1.meals.$post({ json: input })),
  updateMeal: async ({ id, input }: { readonly id: string; readonly input: UpdateMealInput }) => unwrap<null>(await client.api.v1.meals[":id"].$put({ param: { id }, json: input })),
  deleteMeal: async (id: string) => unwrap<null>(await client.api.v1.meals[":id"].$delete({ param: { id } })),
  restoreMeal: async (id: string) => unwrap<null>(await client.api.v1.meals[":id"].restore.$post({ param: { id } })),
  saveWeightGoal: async (input: WeightGoal | null) => unwrap<null>(await client.api.v1["weight-goal"].$put({ json: input })),
  saveCalorieBaseline: async (input: CalorieBaseline | null) => unwrap<null>(await client.api.v1["calorie-baseline"].$put({ json: input })),
  abstinence: async () => unwrap<AbstinenceOverview>(await client.api.v1.abstinence.$get()),
  saveAbstinenceGoal: async (input: AbstinenceGoalInput | null) => unwrap<null>(await client.api.v1.abstinence.goal.$put({ json: input })),
  createAbstinenceEvent: async (input: AbstinenceEventInput) => unwrap<null>(await client.api.v1.abstinence.events.$post({ json: input })),
  createWeight: async (input: Parameters<typeof client.api.v1.weights.$post>[0]["json"]) => unwrap<null>(await client.api.v1.weights.$post({ json: input })),
  financeSummary: async () => unwrap<FinanceSummary>(await client.api.v1.finance.summary.$get()),
  createFinanceTransaction: async (input: Parameters<typeof client.api.v1.finance.transactions.$post>[0]["json"]) => unwrap<null>(await client.api.v1.finance.transactions.$post({ json: input })),
  createFinanceAdjustment: async (input: Parameters<typeof client.api.v1.finance.adjustments.$post>[0]["json"]) => unwrap<null>(await client.api.v1.finance.adjustments.$post({ json: input })),
  createAssetBalance: async (input: Parameters<typeof client.api.v1.finance["asset-balances"]["$post"]>[0]["json"]) => unwrap<null>(await client.api.v1.finance["asset-balances"].$post({ json: input })),
  createNote: async (input: Parameters<typeof client.api.v1.notes.$post>[0]["json"]) => unwrap<null>(await client.api.v1.notes.$post({ json: input })),
  repositories: async () => unwrap<ReadonlyArray<Repository>>(await client.api.v1.repositories.$get()),
  syncRepositories: async () => unwrap<Job>(await client.api.v1.repositories.sync.$post()),
  sourceRepositoryMappings: async () => unwrap<ReadonlyArray<SourceRepositoryMapping>>(await client.api.v1["source-repository-mappings"].$get()),
  upsertSourceRepositoryMapping: async (input: Parameters<typeof client.api.v1["source-repository-mappings"]["$put"]>[0]["json"]) => unwrap<null>(await client.api.v1["source-repository-mappings"].$put({ json: input })),
  jobs: async () => unwrap<ReadonlyArray<Job>>(await client.api.v1.jobs.$get()),
  createAgentJob: async (taskId: string, input: Omit<CreateAgentJobInput, "taskId">) => unwrap<Job>(await client.api.v1.tasks[":id"]["agent-jobs"].$post({
    param: { id: taskId },
    json: input,
  })),
  promoteTask: async (taskId: string, input: { readonly repositoryId: string; readonly target: "github_issue" | "github_project" }) => unwrap<Job>(await client.api.v1.tasks[":id"].promotions.$post({
    param: { id: taskId },
    json: input,
  })),
  cancelJob: async (id: string) => unwrap<null>(await client.api.v1.jobs[":id"].cancel.$post({ param: { id } })),
};
