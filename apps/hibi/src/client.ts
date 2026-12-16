import { localDay, type Activity, type Applicant, type Auth, type View } from "../shared";

export const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const response = await fetch("/api/" + path, { ...init, cache: "no-store" });
  if (!response.ok) {
    if (response.status === 401 || response.status === 403) location.replace("/");
    const body = response.headers.get("content-type")?.includes("application/json")
      ? ((await response.json()) as { error: string })
      : null;
    throw new Error(body?.error ?? "読み込めませんでした。もう一度お試しください。");
  }
  return response.json() as Promise<T>;
};
export const post = (path: string, data: unknown = {}) =>
  request<{ warning?: string }>(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
export const go = (target: string) => {
  location.hash = target;
};
export const today = () => localDay(new Date().toISOString());
export const shift = (date: string, delta: number) =>
  new Date(Date.parse(date) + delta * 86400000).toISOString().slice(0, 10);
export const stamp = (date: string) =>
  new Date(date).toLocaleString("ja-JP", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Tokyo",
  });
export const load = async (hash: string) => {
  const [page = "feed", id, until] = hash.split("/");
  const to = until && /^\d{4}-\d{2}-\d{2}$/u.test(until) && Number.isFinite(Date.parse(until)) ? until : today();
  const auth = await request<Auth>("session");
  const user = auth.user;
  if (!user || user.status !== "approved") return { auth, session: null };
  const view = await request<View>(
    "view?to=" + to + (page === "preview" && id ? "&preview=" + encodeURIComponent(id) : ""),
  );
  const applicants = page === "admin" && user.admin ? await request<Applicant[]>("admin/members") : [];
  const sport = page === "sport" && user.strava && auth.stravaAvailable
    ? await request<Activity[]>("strava/activities").then((activities) => ({ activities, error: null }), (err: Error) => ({ activities: null, error: err.message }))
    : null;
  return { auth, session: { user, view, applicants, sport, page, id, to } };
};
export type Model = NonNullable<Awaited<ReturnType<typeof load>>["session"]>;
export type Run = (work: () => Promise<unknown>, next?: string, message?: string) => void;
export const jpeg = async (file: File) => {
  const image = await createImageBitmap(file);
  const factor = Math.min(1, 1600 / Math.max(image.width, image.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * factor);
  canvas.height = Math.round(image.height * factor);
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("画像を変換できませんでした。"))),
      "image/jpeg",
      0.85,
    ),
  );
};
