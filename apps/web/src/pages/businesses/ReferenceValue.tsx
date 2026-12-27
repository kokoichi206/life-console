import type { Observation } from "@life-console/contracts";

import { quantity } from "./business-portfolio";

export const ReferenceValue = ({ row }: { row: Observation }) => {
  const start = row.start.slice(0, 10);
  const end = row.end.slice(0, 10);
  return (
    <span className="flex flex-wrap items-baseline gap-x-2 text-sm">
      <span className="text-muted-foreground">参考</span>
      <span>{row.metric}</span>
      <strong>{quantity(row.value!, row.unit)}</strong>
      {row.state !== "確認済み" && <span>{row.state}</span>}
      <span className="text-xs text-muted-foreground">
        {row.provider + " " + row.subject + " " + (row.period === "時点" || start === end ? end : start + "〜" + end)}
      </span>
    </span>
  );
};
