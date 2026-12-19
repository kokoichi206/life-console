import { index, integer, primaryKey, real, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { statuses, type Estimate, type Policy } from "../shared";

export const members = sqliteTable("members", {
  id: text().primaryKey(),
  sub: text().unique().notNull(),
  email: text().notNull(),
  name: text().notNull(),
  bio: text().notNull().default(""),
  status: text({ enum: statuses }).notNull(),
  joined: integer().notNull(),
  policy: text({ mode: "json" }).$type<Policy>().notNull(),
  auto: integer({ mode: "boolean" }).notNull().default(true),
  consent: integer({ mode: "boolean" }).notNull().default(false),
  baseline: integer(),
});
const memberKey = () =>
  text()
    .notNull()
    .references(() => members.id);
export const sessions = sqliteTable(
  "sessions",
  { digest: text().primaryKey(), user: memberKey(), expires: integer().notNull() },
  (t) => [index("user_sessions").on(t.user)],
);
export const approvals = sqliteTable("approvals", {
  id: integer().primaryKey(),
  admin: memberKey(),
  target: memberKey(),
  at: integer().notNull(),
  before: text({ enum: statuses }).notNull(),
  after: text({ enum: statuses }).notNull(),
});
export const follows = sqliteTable("follows", { user: memberKey(), target: memberKey() }, (t) => [
  primaryKey({ columns: [t.user, t.target] }),
]);
export const records = sqliteTable(
  "records",
  {
    id: text().primaryKey(),
    author: memberKey(),
    date: text().notNull(),
    kind: text({ enum: ["meal", "weight"] }).notNull(),
    title: text().notNull(),
    memo: text().notNull(),
    photo: text(),
    manual: integer(),
    estimate: text({ mode: "json" }).$type<Estimate>(),
    kg: real(),
    bodyFat: real(),
    revision: text().notNull(),
  },
  (t) => [index("timeline").on(t.date)],
);
export const hearts = sqliteTable("hearts", { user: memberKey(), entry: text().notNull() }, (t) => [
  primaryKey({ columns: [t.user, t.entry] }),
]);
export const strava = sqliteTable("strava", {
  user: memberKey().primaryKey(),
  athlete: integer().unique().notNull(),
  encrypted: text().notNull(),
});
