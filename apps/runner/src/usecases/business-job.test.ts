import { randomUUID } from "node:crypto";

import { ok } from "@life-console/core";
import type { RunnerJob } from "@runner/repositories/api-repository";
import { afterEach, expect, it, vi } from "vitest";

import { createJobExecutorUsecase } from "./job-executor-usecase";

afterEach(() => {
  vi.useRealTimers();
});
it("事業の依頼を許可した資料だけで Orca に渡し、起動後も完了の報告か実行権の終了を待つ", async () => {
  vi.useFakeTimers();
  const brief = {
    businessId: randomUUID(),
    requestId: randomUUID(),
    operation: "制作のみ",
    request: "試作を作成",
    materials: "資料 A",
  };
  const payload = { taskId: "task", repositoryId: "repo", provider: "codex", executionMode: "new_worktree", brief };
  const job = { id: "job", kind: "agent", payloadJson: JSON.stringify(payload), leaseToken: "lease" } as RunnerJob;
  const launchAgent = vi.fn().mockResolvedValue(ok(undefined));
  const validateLease = vi.fn().mockResolvedValueOnce(ok(true)).mockResolvedValueOnce(ok(false));
  const executor = createJobExecutorUsecase({
    api: {
      getAgentContext: vi
        .fn()
        .mockResolvedValue(
          ok({ repositoryPath: "/example", taskTitle: "非公開のタイトル", taskDescription: "非公開の内容" }),
        ),
      validateLease,
    },
    capabilities: { createReportCommand: vi.fn().mockResolvedValue(ok("report-job")) },
    orca: { launchAgent },
    configuration: { apiUrl: "https://example.test" },
  } as unknown as Parameters<typeof createJobExecutorUsecase>[0]);
  const complete = vi.fn();
  const execution = executor.execute(job, new AbortController().signal).then(complete);
  await vi.advanceTimersByTimeAsync(5000);
  expect(launchAgent).toHaveBeenCalledTimes(1);
  const [input] = launchAgent.mock.calls[0]!;
  expect(input).toMatchObject({ provider: "codex", repositoryPath: "/example", executionMode: "new_worktree" });
  for (const part of [
    "制作のみ",
    "試作を作成",
    "資料 A",
    "report-job ask",
    "report-job progress",
    "report-job succeeded",
    "公開、送信、購入",
  ])
    expect(input.prompt).toContain(part);
  expect(input.prompt).not.toMatch(/非公開|lease/u);
  expect(complete).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(5000);
  await execution;
  expect(complete).toHaveBeenCalledWith(expect.objectContaining({ reportedExternally: true }));
});
