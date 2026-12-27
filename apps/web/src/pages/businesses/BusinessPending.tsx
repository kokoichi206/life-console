import { PageHeader } from "../../components/PageHeader";

export const BusinessPending = () => (
  <div role="status" aria-label="事業を読み込み中">
    <PageHeader title="事業一覧" />
    <div className="mb-8 h-9 rounded-md bg-muted" />
    <div className="divide-y" aria-hidden="true">
      {[0, 1, 2, 3, 4].map((key) => (
        <div key={key} className="flex h-24 items-center gap-6">
          <div className="h-5 w-1/4 rounded bg-muted" />
          <div className="h-5 flex-1 rounded bg-muted" />
          <div className="h-5 w-1/6 rounded bg-muted" />
        </div>
      ))}
    </div>
  </div>
);
