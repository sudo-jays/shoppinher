import { Badge } from "@/components/ui/badge";
import { advanceStatusLabel } from "@/lib/domain/cash";

export function AdvanceStatusBadge({
  status,
  overdue,
}: {
  status: string;
  overdue?: boolean;
}) {
  const tone =
    status === "acknowledged"
      ? "bg-success/10 text-success"
      : status === "disputed"
        ? "bg-destructive/10 text-destructive"
        : status === "voided"
          ? ""
          : "bg-warning/10 text-warning";
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <Badge variant={status === "voided" ? "outline" : "secondary"} className={tone}>
        {advanceStatusLabel(status)}
      </Badge>
      {overdue ? <Badge variant="destructive">Over 24 h</Badge> : null}
    </span>
  );
}
