import { randomUUID } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { ok } from "@life-console/core";
import { expect, it, vi } from "vitest";

import { createBusinessRunnerRepository } from "./business-repository";
import type { CommandRepository } from "./command-repository";

it("Mac の設定で許可した事業・入力元・対象だけを読み、備考を報告しない", async () => {
  const directory = await mkdtemp(join(tmpdir(), "business-test-"));
  try {
    const config = join(directory, "source.json"),
      file = join(directory, "input.csv");
    const businessId = randomUUID(),
      sourceId = randomUUID();
    await writeFile(
      config,
      JSON.stringify([
        { businessId, sourceId, files: [file], provider: "店", subjects: ["素材"], metrics: ["取得"], from: "2026-10-01" },
      ]),
    );
    const record = "店,素材,2026-10-05,2026-10-05,日別,取得,4,件,確認済み,,2026-10-05 11 時台 JST,集計画面,送信禁止";
    await writeFile(
      file,
      [
        "販売先,対象,開始日,終了日,集計区分,指標,値,単位,状態,画面の集計日時,取得時間帯,出典,備考",
        record,
        record.replace("素材", "別商品"),
        record.replace("取得", "閲覧"),
        record.replace("店", "別店舗"),
        record.replaceAll("2026-10-05", "2026-09-30"),
      ].join("\n"),
    );
    const repo = createBusinessRunnerRepository({ execute: vi.fn() }, config);
    expect((await repo.collect(randomUUID(), sourceId)).ok).toBe(false);
    const result = await repo.collect(businessId, sourceId);
    expect(result).toMatchObject({ ok: true, value: [{ value: 4, metric: "取得" }] });
    expect(JSON.stringify(result)).not.toContain("送信禁止");
  } finally {
    await rm(directory, { recursive: true });
  }
});
it("相談はツールを止めた CLI の標準入力に渡し、壊れた回答を成功にしない", async () => {
  const execute = vi.fn<CommandRepository["execute"]>().mockResolvedValue(ok({ stdout: "{}", stderr: "" }));
  const repo = createBusinessRunnerRepository({ execute }, undefined);
  const input = {
    question: "今週の変化",
    automatic: false,
    previous: [],
    scope: [{ name: "架空店", id: randomUUID(), evidence: "前回差", series: [] }],
  };
  expect((await repo.review(input, new AbortController().signal)).ok).toBe(false);
  const [, args, options] = execute.mock.calls[0]!;
  expect(args[args.indexOf("--tools") + 1]).toBe("");
  expect(args).toContain("--strict-mcp-config");
  expect(args).toContain("--safe-mode");
  expect(options?.stdin).toEqual(JSON.stringify(input));
});
