export const taskAreas = ["work", "personal"] as const;
export type TaskArea = typeof taskAreas[number];

export const taskStatuses = ["inbox", "todo", "doing", "done", "canceled"] as const;
export type TaskStatus = typeof taskStatuses[number];

export const conversationClassifications = ["unprocessed", "task_candidate", "reference", "no_action"] as const;
export type ConversationClassification = typeof conversationClassifications[number];

export const connectorKinds = ["slack", "chatwork", "talknote", "gmail"] as const;
export type ConnectorKind = typeof connectorKinds[number];

export const repositoryRoles = ["work", "context", "default_work", "always_read"] as const;
export type RepositoryRole = typeof repositoryRoles[number];

export const sourceScopes = ["channel", "room"] as const;
export type SourceScope = typeof sourceScopes[number];

export const sourceMappingConnectors = ["slack", "chatwork"] as const;
export type SourceMappingConnector = typeof sourceMappingConnectors[number];

export const jobStatuses = ["queued", "claimed", "running", "waiting_for_user", "succeeded", "failed", "canceled", "lost", "expired", "skipped_precondition"] as const;
export type JobStatus = typeof jobStatuses[number];

export const jobKinds = ["slack_sync", "chatwork_sync", "gmail_sync", "talknote_sync", "reply_drafts", "conversation_reply", "weight_import", "weight_obsidian_export", "finance_import", "nutrition_analysis", "strava_calories_sync", "agent", "github_promotion", "backup", "repository_scan", "business_sync", "business_review"] as const;
export type JobKind = typeof jobKinds[number];

export const stravaCaloriesStatuses = ["pending", "measured", "unavailable"] as const;
export type StravaCaloriesStatus = typeof stravaCaloriesStatuses[number];

export const agentProviders = ["codex", "claude"] as const;
export type AgentProvider = typeof agentProviders[number];

export const scheduleIntervals = ["hourly", "every_2_hours", "daily", "weekly"] as const;

export const scheduleCoalescingModes = ["skip_if_pending", "queue_all"] as const;

export const financeEntryKinds = ["income", "expense"] as const;
export type FinanceEntryKind = typeof financeEntryKinds[number];

export const assetKinds = ["cash", "investment", "debt"] as const;
export type AssetKind = typeof assetKinds[number];

export const replyDraftStatuses = ["ready", "replied", "no_action", "needs_review"] as const;
export type ReplyDraftStatus = typeof replyDraftStatuses[number];

export const mealPhotoVariants = ["original", "blurred"] as const;
export type MealPhotoVariant = typeof mealPhotoVariants[number];

export const mealPhotoContentTypes = ["image/jpeg", "image/png", "image/webp"] as const;
export type MealPhotoContentType = typeof mealPhotoContentTypes[number];

export const nutritionQuantityBases = ["memo", "photo", "standard_portion"] as const;
export const nutritionMemoRelations = ["supplement", "additional", "meal_description", "none", "uncertain"] as const;

export type NutritionFoodEstimate = {
  readonly name: string;
  readonly portionDescription: string;
  readonly estimatedWeightGrams: number | null;
  readonly quantityBasis: typeof nutritionQuantityBases[number];
  readonly memoRelation: typeof nutritionMemoRelations[number];
  readonly caloriesKcal: number;
  readonly proteinGrams: number;
  readonly fatGrams: number;
  readonly carbohydrateGrams: number;
  readonly estimationBasis: string;
};

export type NutritionEstimateDetails = {
  readonly promptVersion: string;
  readonly input: { readonly memo: string; readonly photoIds: ReadonlyArray<string> };
  readonly items: ReadonlyArray<NutritionFoodEstimate>;
  readonly memoInterpretation: string;
  readonly assumptions: ReadonlyArray<string>;
};

export const weightSources = ["manual", "csv"] as const;
export type WeightSource = typeof weightSources[number];

export const orcaStatuses = ["healthy", "unreachable", "unknown"] as const;
export type OrcaStatus = typeof orcaStatuses[number];

export const jobCompletionOutcomes = ["succeeded", "failed", "canceled", "skipped_precondition"] as const;
export type JobCompletionOutcome = typeof jobCompletionOutcomes[number];

export const agentExecutionModes = ["main_checkout", "new_worktree"] as const;

export const promotionTargets = ["github_issue", "github_project"] as const;

export const monitorServices = ["runner", "slack", "chatwork", "talknote", "gmail", "calendar", "orca"] as const;
export type MonitorService = typeof monitorServices[number];

export const monitorOutcomes = ["healthy", "auth_required", "permission_denied", "unavailable", "timeout", "invalid_response", "not_configured"] as const;
export type MonitorOutcome = typeof monitorOutcomes[number];

export const monitorNotificationKinds = ["alert", "recovery"] as const;
export type MonitorNotificationKind = typeof monitorNotificationKinds[number];

export const monitorNotificationStatuses = ["pending", "sending", "accepted", "expired", "canceled"] as const;

export const monitorDeliveryOutcomes = ["accepted", "expired", "failed"] as const;
export type MonitorDeliveryOutcome = typeof monitorDeliveryOutcomes[number];

export const workConfirmationKinds = ["review", "decision", "merge"] as const;
export const workConfirmationStatuses = ["pending", "done"] as const;
export const workConfirmationEvidenceStates = ["confirmed", "unconfirmed"] as const;
export const workConfirmationCompletedBy = ["user", "source"] as const;
export const workConfirmationNotificationStatuses = ["pending", "sending", "accepted", "expired", "canceled"] as const;

export const calendarEventSources = ["garbage"] as const;
export const calendarEventStatuses = ["active", "canceled"] as const;
export const tokushimaCollectionDistricts = ["C", "D"] as const;
export const calendarReminderSlots = ["previous_day", "same_day"] as const;
export const calendarReminderStatuses = ["scheduled", "delivering", "finished", "canceled", "missed"] as const;

export const metricPeriods = ["日別", "月初来", "公開後累計", "累計", "時点", "期間"] as const;
export const metricStates = ["未確認", "未集計", "対象外", "暫定", "途中", "確認済み", "テスト混在", "本人確認分"] as const;
export const businessDecisions = ["実施", "掲載", "修正依頼", "保留", "見送り", "継続", "改善", "停止"] as const;
export const businessFormats = ["販売", "分配", "動画", "手入力"] as const;
export const businessOperations = ["調査のみ", "制作のみ"] as const;
export type BusinessGoal = {
  metric: string; unit: string; value: number; sourceId?: string | undefined;
} & (
  | { basis: "最新値"; seriesKey?: string | undefined }
  | {
    basis: "暦月" | "公開後"; start: string; days: number; comparison: string;
    repeatMonthly?: boolean | undefined; referenceKey?: string | undefined;
  }
);
export type MonthlyClosing = {
  received: number | null; transfer: number | null; listing: number | null; advertising: number | null;
  production: number | null; minutes: number | null; unattended: number | null; source: string;
};
