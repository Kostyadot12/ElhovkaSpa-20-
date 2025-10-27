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
  confirmed: {
    label: "Подтверждено",
    icon: CheckCircle2,
    variant: "default",
    className: "bg-blue-500/10 text-blue-700 dark:text-blue-400 border-blue-500/20",
  },
  attended: {
    label: "Посещено",
    icon: CheckCircle2,
    variant: "default",
    className: "bg-green-500/10 text-green-700 dark:text-green-400 border-green-500/20",
  },
  cancelled: {
    label: "Отменено",
    icon: XCircle,
    variant: "outline",
    className: "bg-red-500/10 text-red-700 dark:text-red-400 border-red-500/20",
  },
  pending: {
    label: "Ожидает",
    icon: Clock,
    variant: "secondary",
    className: "bg-yellow-500/10 text-yellow-700 dark:text-yellow-400 border-yellow-500/20",
  },
  "no-show": {
    label: "Не пришел",
    icon: AlertCircle,
    variant: "outline",
    className: "bg-orange-500/10 text-orange-700 dark:text-orange-400 border-orange-500/20",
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
