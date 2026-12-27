import type { BusinessWorkspace } from "@life-console/contracts";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { delay, http, HttpResponse } from "msw";
import { useMemo } from "react";
import { expect } from "storybook/test";

import { BusinessesPage } from "./BusinessesPage";
import { parseBusinessSearch } from "./queries";

const id = "bcbcad5e-d990-480d-8d57-a50b46234e79";
const time = "2026-01-02T00:00:00.000Z";
const empty: BusinessWorkspace = {
  businesses: [],
  experiments: [],
  decisions: [],
  sources: [],
  reviews: [],
  goals: [],
  attempts: [],
  observations: [],
  links: [],
  closings: [],
};
const workspace: BusinessWorkspace = {
  ...empty,
  businesses: [
    {
      id,
      name: "架空の図案室",
      repositoryId: null,
      policy: "少量ずつ試作",
      createdAt: time,
      updatedAt: time,
      goals: [
        { metric: "注文数", unit: "件", value: 10, basis: "暦月", start: "2026-01-01", days: 31, comparison: "前回差" },
      ],
      delegateReview: false,
    },
  ],
  observations: [
    {
      businessId: id,
      provider: "サンプル店",
      subject: "商品全体",
      period: "月初来",
      format: "販売",
      start: "2026-01-01",
      end: "2026-01-02",
      metric: "注文数",
      value: 0,
      unit: "件",
      source: "架空集計",
      state: "確認済み",
      observedAt: time,
      fetchedAt: time,
      valueChangedAt: time,
    },
  ],
};
const fixtures = (data: BusinessWorkspace, state?: "error" | "loading" | "saving") => ({
  msw: {
    handlers: [
      http.get("*/api/v1/businesses", async () => {
        if (state === "loading") await delay("infinite");
        return state === "error"
          ? HttpResponse.json({ error: { message: "事業を取得できません。" } }, { status: 500 })
          : HttpResponse.json({ data });
      }),
      http.get("*/api/v1/repositories", () => HttpResponse.json({ data: [] })),
      http.post("*/api/v1/businesses", async () => {
        if (state === "saving") await delay("infinite");
        return HttpResponse.json({ data: null });
      }),
    ],
  },
});
const meta = {
  title: "Pages/事業",
  component: BusinessesPage,
  parameters: fixtures(workspace),
  decorators: [
    (Story) => {
      const router = useMemo(() => {
        const root = createRootRoute();
        const route = createRoute({
          getParentRoute: () => root,
          path: "/businesses",
          validateSearch: parseBusinessSearch,
          component: Story,
        });
        return createRouter({
          routeTree: root.addChildren([route]),
          history: createMemoryHistory({ initialEntries: ["/businesses?month=2026-01"] }),
        });
      }, [Story]);
      return <RouterProvider router={router} />;
    },
  ],
} satisfies Meta<typeof BusinessesPage>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Portfolio: Story = {
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText("0 %")).toBeVisible();
    await userEvent.click(canvas.getByRole("link", { name: "架空の図案室" }));
    await expect(await canvas.findByText("0 件")).toBeVisible();
    await userEvent.click(canvas.getByRole("link", { name: "事業の詳細" }));
    await expect(await canvas.findByRole("heading", { name: "次の確認" })).toBeVisible();
    await userEvent.click(canvas.getByRole("link", { name: "施策・判断へ" }));
    await userEvent.click(await canvas.findByRole("link", { name: "事業一覧" }));
    await expect(await canvas.findByLabelText("精算対象月")).toHaveValue("2026-01");
    await userEvent.click(canvas.getByRole("link", { name: "架空の図案室" }));
    await userEvent.click(await canvas.findByRole("link", { name: "実績を確認する" }));
    await expect(await canvas.findByRole("heading", { name: "月の手取りと効率" })).toBeVisible();
    await expect(canvas.getByLabelText("精算対象月")).toHaveValue("2026-01");
  },
};
export const Empty: Story = { parameters: fixtures(empty) };
export const Loading: Story = { parameters: fixtures(empty, "loading") };
export const Failure: Story = { parameters: fixtures(empty, "error") };
export const Saving: Story = {
  parameters: fixtures(workspace, "saving"),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByText("全体目標を設定"));
    await userEvent.type(canvas.getByRole("spinbutton"), "100");
    await userEvent.click(canvas.getByRole("button", { name: "目標を保存" }));
    await expect(await canvas.findByRole("button", { name: "保存中…" })).toBeDisabled();
  },
};

const sourceId = "bcbcad5e-d990-480d-8d57-a50b46234e77";
const sample = workspace.businesses[0]!;
const pending: BusinessWorkspace = {
  ...workspace,
  businesses: [{ ...sample, goals: [{ ...sample.goals[0]!, sourceId }] },
    { ...sample, name: "写真講座", id: "bcbcad5e-d990-480d-8d57-a50b46234e73" }],
  experiments: [{
    id: "bcbcad5e-d990-480d-8d57-a50b46234e74", businessId: id, change: "見本を追加するか", hypothesis: "注文に結びつくか確認します。",
    metric: "注文数", baseline: "商品一覧の集計", stop: "次回の注文が同じ場合", createdAt: time,
    checkAt: null, pending: true, performedAt: null, evidenceKey: null,
  }],
  sources: [{
    id: sourceId, businessId: id, name: "販売記録", enabled: false, nextRunAt: time, interval: "daily", graceHours: 24,
    notify: false, lastSuccess: null, lastJob: null, recoveredAt: null, firstDay: null, lastDay: null,
    gaps: "", waiting: false, incident: false,
  }],
};

export const DecisionPanel: Story = {
  parameters: fixtures(pending, "saving"),
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByRole("heading", { name: "要判断" })).toBeVisible();
    await expect(canvas.getByRole("heading", { name: "経過を見る" })).toBeVisible();
    await userEvent.click(canvas.getByRole("link", { name: sample.name }));
    await expect(await canvas.findByRole("heading", { name: "見本を追加するか" })).toBeVisible();
    await userEvent.click(canvas.getByText("判断の根拠"));
    await expect(canvas.getByText("商品一覧の集計")).toBeVisible();
    await userEvent.click(canvas.getByRole("link", { name: "事業一覧に戻る" }));
    await userEvent.click(await canvas.findByRole("button", { name: "販売記録の更新を依頼" }));
    await expect(await canvas.findByRole("button", { name: "販売記録の依頼中" })).toBeDisabled();
  },
};

const readers = { basis: "最新値", metric: "読者数", unit: "人", value: 100 } as const;
const count = {
  ...workspace.observations[0]!, metric: readers.metric, unit: readers.unit, value: 35,
  period: "時点" as const, start: "2026-01-02", end: "2026-01-02", subject: "全読者",
};

export const CurrentValue: Story = {
  parameters: fixtures({ ...workspace, businesses: [{ ...sample, goals: [readers] }], observations: [count] }),
  play: async ({ canvas, userEvent }) => {
    await expect(await canvas.findByText("35 %")).toBeVisible();
    await expect(canvas.getByText("あと 65 人")).toBeVisible();
    await userEvent.click(canvas.getByRole("link", { name: sample.name }));
    await userEvent.click(await canvas.findByRole("link", { name: "目標を編集" }));
    await expect(await canvas.findByLabelText("目標の判定")).toHaveValue("最新値");
    await expect(canvas.queryByLabelText("公開日")).not.toBeVisible();
    await userEvent.selectOptions(canvas.getByLabelText("目標の判定"), "公開後");
    await expect(canvas.getByLabelText("公開日")).toBeVisible();
  },
};

export const Provisional: Story = {
  parameters: fixtures({ ...workspace, businesses: [{ ...sample, goals: [readers] }], observations: [{ ...count, state: "暫定" }] }),
  play: async ({ canvas }) => {
    await expect(await canvas.findByText("参考")).toBeVisible();
    await expect(canvas.getByText("暫定")).toBeVisible();
    await expect(canvas.getByText("35 人")).toBeVisible();
    await expect(canvas.queryByText("35 %")).toBeNull();
  },
};

export const ChooseReading: Story = {
  parameters: fixtures({ ...workspace, observations: [count] }),
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(await canvas.findByRole("link", { name: sample.name + "の実績を選ぶ" }));
    const reference = await canvas.findByLabelText("期間の実績がないときの参考値");
    const option = canvas.getByRole("option", { name: /読者数 35 人.*全読者.*2026-01-02/u });
    await userEvent.selectOptions(reference, option);
    await expect(canvas.getByLabelText("指標")).toHaveValue("注文数");
    await userEvent.selectOptions(canvas.getByLabelText("目標の判定"), "最新値");
    await userEvent.selectOptions(canvas.getByLabelText("使う実績"), canvas.getByRole("option", { name: /読者数 35 人/u }));
    await expect(canvas.getByLabelText("指標")).toHaveValue("読者数");
    await expect(canvas.getByLabelText("単位")).toHaveValue("人");
  },
};
