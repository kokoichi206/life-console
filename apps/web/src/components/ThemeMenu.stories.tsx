import type { Meta, StoryObj } from "@storybook/react-vite";
import { expect, waitFor, within } from "storybook/test";

import { ThemeMenu } from "./ThemeMenu";

const meta = { title: "Components/ThemeMenu", component: ThemeMenu, args: { alwaysVisible: true } } satisfies Meta<typeof ThemeMenu>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Selection: Story = {
  play: async ({ canvas, canvasElement, userEvent }) => {
    const screen = within(canvasElement.ownerDocument.body);
    const root = canvasElement.ownerDocument.documentElement;
    const trigger = canvas.getByRole("button", { name: "表示テーマ" });
    const selectTheme = async (name: string) => {
      const item = await screen.findByRole("menuitemradio", { name });
      await userEvent.click(item);
      // 閉じ始めると aria-expanded が先に変わり、メニューとフォーカスガードはまだ残る。
      await waitFor(() => expect(item).not.toBeInTheDocument());
      await expect(trigger).toHaveAttribute("aria-expanded", "false");
    };
    await userEvent.click(trigger);
    await selectTheme("ダーク");
    await expect(root).toHaveClass("dark");
    await userEvent.click(trigger);
    await expect(await screen.findByRole("menuitemradio", { name: "ダーク" })).toHaveAttribute("aria-checked", "true");
    await selectTheme("ライト");
    await expect(root).not.toHaveClass("dark");
    await userEvent.click(trigger);
    await selectTheme("端末に合わせる");
    await expect(localStorage.getItem("life-console-theme")).toBe("system");
    // 設定の保存直後はフォーカス制御用の要素が残り、アクセシビリティ検査と競合する。
    await waitFor(() => expect(screen.queryByRole("menu", { hidden: true })).not.toBeInTheDocument());
  },
};
