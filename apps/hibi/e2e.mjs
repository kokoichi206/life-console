import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { stdout } from "node:process";

import { chromium } from "playwright";

const origin = "http://127.0.0.1:8792";
const app = await chromium.launch();
const errors = [];
const login = async (id) => {
  const page = await app.newPage({
    baseURL: origin,
    viewport: { width: 390, height: 844 },
    colorScheme: id === "owner" ? "dark" : "light",
  });
  page.setDefaultTimeout(5500);
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("dialog", (dialog) => {
    void dialog.accept();
  });
  await page.goto("/");
  await page.selectOption("select", id);
  await page.getByText("ローカルでログイン").click();
  await page.locator("select[name=id]").waitFor({ state: "hidden" });
  return page;
};
const click = (page, name) => page.getByText(name, { exact: true }).first().click();
const body = async (page, path = "view") => {
  const result = await page.request.get("/api/" + path);
  assert.equal(result.status(), 200, path);
  return result.json();
};
const nav = (page, key) => page.locator("nav a[href=\"#" + key + "\"]").click();
const save = async (page) => {
  await click(page, "保存する");
  await page.getByText("記録履歴").waitFor();
};
const update = (page, path, data) => page.request.post("/api/" + path, { headers: { origin }, data });
const capture = async (page, name) => {
  assert(await page.locator("html").evaluate((html) => html.scrollWidth <= html.clientWidth));
  await page.screenshot({ path: "test-results/" + name + ".png" });
};
try {
  const owner = await login("owner"),
    member = await login("yuu");
  const state = await body(member, "session");
  assert(state.local && !state.google && !state.ai);
  assert.equal(state.user.status, "new", "検証専用の空の D1 を使用してください");
  await member.locator("[name=name]").fill("悠");
  await click(member, "参加を申請");
  await member.getByText("承認を待っています").waitFor();
  assert.equal((await member.request.get("/api/view")).status(), 403);
  assert.equal((await member.request.post("/api/profile", { data: { name: "test" } })).status(), 403);
  await nav(owner, "me");
  await click(owner, "参加の管理");
  await click(owner, "承認する");
  await owner.getByText("利用を停止する").waitFor();
  await click(member, "状態を確認");
  await nav(member, "meal");
  assert(await member.getByRole("checkbox").isChecked());
  assert(!(await member.locator("main").innerText()).includes("Life Console"));
  assert.equal((await member.request.get("/api/admin/members")).status(), 404);
  await click(member, "食事を記録");
  const image = await member.locator("main").evaluate((el) => {
    const canvas = el.ownerDocument.createElement("canvas");
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ef9823";
    ctx.fillRect(0, 0, 300, 150);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  await member
    .locator("[name=photo]")
    .setInputFiles({ name: "test.png", mimeType: "image/png", buffer: Buffer.from(image, "base64") });
  await member.locator("[name=title]").fill("朝のトースト");
  await member.locator("[name=memo]").fill("非公開メモ");
  await member.locator("[name=manual]").fill("347");
  await save(member);
  await member.reload();
  await member.getByText("朝のトースト").waitFor();
  await capture(member, "meal");
  const meal = (await body(member)).own[0];
  const photo = meal.photos[0];
  assert.equal((await member.request.get(photo)).status(), 200);
  assert.equal((await owner.request.get(photo)).status(), 404);
  assert.equal((await body(owner)).feed.length, 0);
  await nav(member, "weight");
  await click(member, "体重を記録");
  await member.locator("[name=kg]").fill("62.4");
  await member.locator("[name=bodyFat]").fill("21.5");
  await save(member);
  await member.locator("header [aria-label=公開範囲]").click();
  for (const name of ["プロフィール", "タイムライン", "体重を測定したこと"])
    await member.getByRole("checkbox", { name, exact: true }).check();
  await capture(member, "privacy");
  await click(member, "設定を保存");
  await member.getByText("マイプロフィール").waitFor();
  const ownerId = (await body(owner, "session")).user.id;
  await click(member, "フォローとメンバー");
  await member.locator("a[href=\"#person/" + ownerId + "\"]").click();
  await click(member, "フォローする");
  await member.getByText("フォローを外す").waitFor();
  assert.equal((await body(owner)).feed.length, 0);
  assert.equal((await update(owner, "follow/" + meal.author, { enabled: true })).status(), 200);
  const shared = await body(owner);
  assert.equal(shared.feed.length, 2);
  assert.equal(shared.profiles.length, 2);
  assert(!JSON.stringify(shared).includes("非公開メモ"));
  assert.equal(shared.feed.find((m) => m.kind === "meal").calories, null);
  assert.equal(shared.feed[0].kg, null);
  assert.equal(shared.feed[0].bodyFat, null);
  assert.equal((await owner.request.get(photo)).status(), 200);
  await nav(owner, "feed");
  await owner.getByText("朝のトースト").waitFor();
  await owner.getByRole("button", { name: "ハートを送る" }).first().click();
  await owner.getByRole("button", { name: "ハートを取り消す" }).waitFor();
  await capture(owner, "feed");
  await click(member, "フォローを外す");
  await member.getByText("フォローする").waitFor();
  assert.equal((await owner.request.get(photo)).status(), 404);
  assert.equal((await body(owner)).profiles.length, 0);
  assert.equal((await update(owner, "heart/" + meal.id, { enabled: true, to: meal.date.slice(0, 10) })).status(), 404);
  const other = await login("aoi");
  await other.locator("[name=name]").fill("あおい");
  await click(other, "参加を申請");
  await other.getByText("承認を待っています").waitFor();
  const otherId = (await body(other, "session")).user.id;
  assert.equal((await update(owner, "admin/members/" + otherId, { status: "approved" })).status(), 200);
  assert.equal(
    (await other.request.delete("/api/entries/" + meal.id, { headers: { origin, "If-Match": meal.revision } })).status(),
    404,
  );
  assert.equal(
    (
      await other.request.post("/api/entries/" + meal.id, {
        headers: { origin },
        multipart: {
          entry: JSON.stringify({
            kind: "meal",
            title: "変更",
            memo: "",
            manual: 200,
            removePhoto: true,
            consent: false,
          }),
        },
      })
    ).status(),
    404,
  );
  assert.equal((await other.request.get(photo)).status(), 404);
  await nav(member, "meal");
  await click(member, "朝のトースト");
  await member.locator("[name=manual]").fill("355");
  await save(member);
  assert.equal((await body(member)).own.find((i) => i.id === meal.id).calories, 355);
  await click(member, "朝のトースト");
  await click(member, "この記録を削除");
  await member.getByText("記録履歴").waitFor();
  assert.equal((await member.request.get(photo)).status(), 404);
  assert.equal((await update(owner, "admin/members/" + meal.author, { status: "paused" })).status(), 200);
  assert.equal((await member.request.get("/api/view")).status(), 401);
  assert.equal(
    (await body(owner)).members.some((m) => m.id === meal.author),
    false,
  );
  assert.deepEqual(errors, []);
  stdout.write("承認・写真・食事・体重・相互フォロー・非公開・編集・削除・停止を確認しました。\n");
} finally {
  await app.close();
}
