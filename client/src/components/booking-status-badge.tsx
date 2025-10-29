import { Badge } from "@/components/ui/badge";
import { CheckCircle2, XCircle, Clock, Calendar, AlertCircle } from "lucide-react";
import { BookingStatus } from "@shared/schema";
import { cn } from "@/lib/utils";

interface BookingStatusBadgeProps {
  status: BookingStatus;
  className?: string;
}

const statusConfig: Record<
  BookingStatus,
  {
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    variant: "default" | "secondary" | "destructive" | "outline";
    className: string;
  }
> = {
  waiting: {
    label: "Ожидание",
    icon: Clock,
    variant: "secondary",
    className: "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300 border-yellow-300 dark:border-yellow-800",
  },
  attended: {
    label: "Пришел",
    icon: CheckCircle2,
    variant: "default",
    className: "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300 border-green-300 dark:border-green-800",
  },
  "no-show": {
    label: "Не пришел",
    icon: AlertCircle,
    variant: "outline",
    className: "bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-300 border-orange-300 dark:border-orange-800",
  },
  confirmed: {
    label: "Подтвердил",
    icon: CheckCircle2,
    variant: "default",
    className: "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300 border-blue-300 dark:border-blue-800",
  },
};

export function BookingStatusBadge({ status, className }: BookingStatusBadgeProps) {
  const config = statusConfig[status];
  const Icon = config.icon;

  return (
    <Badge
      variant={config.variant}
      className={cn("gap-1 px-3 py-1 text-xs font-medium", config.className, className)}
      data-testid={`badge-status-${status}`}
    >
      <Icon className="h-3 w-3" />
      {config.label}
    </Badge>
  );
}
