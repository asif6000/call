import { Badge, type BadgeProps } from "@/components/ui/badge";
import { titleCase } from "@/lib/utils";

const STATUS_VARIANTS: Record<string, NonNullable<BadgeProps["variant"]>> = {
  queued: "info",
  received: "info",
  processing: "warning",
  ringing: "info",
  answered: "primary",
  completed: "success",
  busy: "warning",
  no_answer: "warning",
  failed: "danger",
  rejected: "danger",
  cancelled: "default",
  pending: "warning",
  granted: "success",
  revoked: "danger",
  active: "success",
  inactive: "default",
};

export function StatusBadge({ status }: { status: string | null | undefined }) {
  if (!status) return <Badge variant="outline">Unknown</Badge>;
  return <Badge variant={STATUS_VARIANTS[status] ?? "default"}>{titleCase(status)}</Badge>;
}
