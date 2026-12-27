import { parse } from "csv-parse/browser/esm/sync";

import { observationSchema, type Observation } from "./business";

const sales = "販売先,対象,開始日,終了日,集計区分,指標,値,単位,状態,画面の集計日時,取得時間帯,出典".split(",");
const distribution = "商品 ID,販売開始日,累計日数,販売数,送信数,確定分配額円,制作費円,作業分数".split(",");
const video
  = "episode,format,variant,window_start,window_end,checked_at,views,watch_hours,avg_view_s,net_subscribers,impressions,ctr_pct,retention_30s_pct,engaged_views,from_shorts_views,ad_revenue_jpy".split(
    ",",
  );
const amount = (cell: string) => (cell === "" ? null : /^-?\d+(?:\.\d+)?$/u.test(cell) ? Number(cell) : NaN);

// 範囲と「時台」はいずれも下限を使い、順序不明の同時刻の訂正は衝突として扱う。
const timestamp = (cell: string) => {
  const parts = /^(\d{4}-\d\d-\d\d) (\d\d)(?:\s*時台|:(\d\d)(?:[〜～](\d\d):(\d\d))?) JST(?:（[^）]*）)?$/u.exec(cell);
  return parts ? `${parts[1]}T${parts[2]}:${parts[3] ?? "00"}:00+09:00` : cell;
};
export const parseBusinessCsv = (csv: string, capturedAt: string) => {
  const rows: Observation[] = [];
  const errors: string[] = [];
  let records: { record: string[]; info: { lines: number } }[];
  try {
    records = parse(csv, {
      bom: true,
      skip_empty_lines: true,
      trim: true,
      info: true,
      relax_column_count: true,
    }) as unknown as typeof records;
  } catch (error) {
    const line = error instanceof Error && "lines" in error ? error.lines : 1;
    return { rows, errors: [`${String(line)} 行目 引用符または改行が不正です。`] };
  }
  const header = records.shift()?.record ?? [];
  const columns = [sales, distribution, video].find((required) => required.every((key) => header.includes(key)));
  if (!columns || new Set(header).size !== header.length)
    return { rows, errors: ["1 行目 販売・分配・動画の列名と重複を確認してください。"] };
  for (const { record, info } of records) {
    const reject = (message: string) => errors.push(`${info.lines} 行目 ${message}`);
    if (record.length !== header.length) {
      reject("見出しと列数が異なります。");
      continue;
    }
    const read = (key: string) => record[header.indexOf(key)]!;
    const add = (input: unknown) => {
      const parsed = observationSchema.safeParse(input);
      if (parsed.success) rows.push(parsed.data);
      else {
        const issue = parsed.error.issues[0]!;
        const fields: Record<string, string> = {
          provider: "販売先",
          subject: "対象",
          start: "開始日",
          end: "終了日",
          observedAt: "画面の集計日時",
          fetchedAt: "取得時間帯",
          period: "集計区分",
          state: "状態",
          metric: "指標",
          unit: "単位",
          source: "出典",
          value: "数値",
        };
        reject(issue.code === "custom" ? issue.message : `${fields[String(issue.path[0])] ?? "入力"}が不正です。`);
      }
    };
    if (columns === sales) {
      add({
        format: "販売",
        provider: read("販売先"),
        subject: read("対象"),
        start: read("開始日"),
        end: read("終了日"),
        period: read("集計区分"),
        metric: read("指標"),
        value: amount(read("値")),
        unit: read("単位"),
        state: read("状態"),
        observedAt: timestamp(read("画面の集計日時")) || null,
        fetchedAt: timestamp(read("取得時間帯")),
        source: read("出典"),
      });
    } else if (columns === distribution) {
      const start = read("販売開始日");
      const days = amount(read("累計日数"));
      if (!days || !Number.isSafeInteger(days) || days < 1 || days > 36500 || !Number.isFinite(Date.parse(start))) {
        reject("販売開始日または累計日数が不正です。");
        continue;
      }
      const end = new Date(Date.parse(start) + (days - 1) * 86400000).toISOString().slice(0, 10);
      for (const [metric, unit] of [
        ["販売数", "件"],
        ["送信数", "件"],
        ["確定分配額円", "円"],
        ["制作費円", "円"],
        ["作業分数", "分"],
      ] as const) {
        const value = amount(read(metric));
        add({
          format: "分配",
          provider: "分配",
          subject: read("商品 ID"),
          start,
          end,
          period: "公開後累計",
          metric,
          unit,
          value,
          state: value === null ? "未確認" : "確認済み",
          observedAt: null,
          fetchedAt: capturedAt,
          source: "分配 CSV",
        });
      }
    } else {
      const boundary = (key: string) => {
        const cell = read(key).replace(/(T\d\d:\d\d)(?=$|Z|[+-])/u, "$1:00");
        return /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?$/u.test(cell) ? cell + "+09:00" : cell;
      };
      const start = boundary("window_start"), end = boundary("window_end");
      if (!start && !end && video.slice(6).every((key) => !read(key))) continue;
      for (const [i, metric] of video.slice(6).entries()) {
        const value = amount(read(metric));
        add({
          format: "動画",
          provider: "動画",
          subject: [read("episode"), read("format"), read("variant")].join("/"),
          start,
          end,
          period: "期間",
          metric,
          unit: ["回", "時間", "秒", "人", "回", "%", "%", "回", "回", "円"][i],
          value,
          state: value === null ? "未確認" : "確認済み",
          observedAt: timestamp(read("checked_at")),
          fetchedAt: timestamp(read("checked_at")),
          source: "動画 CSV",
        });
      }
    }
  }
  if (!rows.length && !errors.length) errors.push("集計対象の行がありません。");
  return { rows, errors: [...new Set(errors)] };
};
