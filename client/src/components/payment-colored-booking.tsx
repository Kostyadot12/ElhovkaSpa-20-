import { BookingRecord } from "@shared/schema";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { CreditCard, Ticket, DollarSign, Clock, User } from "lucide-react";
import { cn } from "@/lib/utils";

interface PaymentColoredBookingProps {
  booking: BookingRecord;
  onClick?: () => void;
}

export function PaymentColoredBooking({ booking, onClick }: PaymentColoredBookingProps) {
  const paymentType = (booking.payment_type || 'cash') as 'cash' | 'subscription' | 'mixed';
  
  const paymentConfig: Record<'cash' | 'subscription' | 'mixed', {
    bg: string;
    border: string;
    text: string;
    icon: typeof CreditCard;
    label: string;
    badgeVariant: "default" | "secondary" | "outline";
  }> = {
    cash: {
      bg: "bg-green-100 dark:bg-green-900/30",
      border: "border-green-300 dark:border-green-700",
      text: "text-green-900 dark:text-green-100",
      icon: CreditCard,
      label: "Деньги",
      badgeVariant: "default" as const,
    },
    subscription: {
      bg: "bg-amber-100 dark:bg-amber-900/30",
      border: "border-amber-300 dark:border-amber-700",
      text: "text-amber-900 dark:text-amber-100",
      icon: Ticket,
      label: "Абонемент",
      badgeVariant: "secondary" as const,
    },
    mixed: {
      bg: "bg-orange-100 dark:bg-orange-900/30",
      border: "border-orange-300 dark:border-orange-700",
      text: "text-orange-900 dark:text-orange-100",
      icon: DollarSign,
      label: "Смешанная",
      badgeVariant: "outline" as const,
    },
  };

  const config = paymentConfig[paymentType];
  const PaymentIcon = config.icon;
  
  const bookingDate = new Date(booking.datetime * 1000);
  const clientName = booking.client?.name || "Без имени";
  const staffName = booking.staff?.name || "Не указан";
  const amount = booking.payment_amount ? (booking.payment_amount / 100).toLocaleString('ru-RU') : '0';

  return (
    <Card
      className={cn(
        "p-4 border-2 cursor-pointer transition-all",
        config.bg,
        config.border,
        "hover-elevate active-elevate-2"
      )}
      onClick={onClick}
      data-testid={`booking-card-${booking.id}`}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-2">
            <PaymentIcon className={cn("h-4 w-4 flex-shrink-0", config.text)} />
            <Badge variant={config.badgeVariant} className="text-xs">
              {config.label}
            </Badge>
            <span className={cn("text-xs font-medium", config.text)}>
              {amount} ₽
            </span>
          </div>
          
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <User className={cn("h-3.5 w-3.5 flex-shrink-0", config.text)} />
              <span className={cn("text-sm font-medium truncate", config.text)}>
                {clientName}
              </span>
            </div>
            
            <div className="flex items-center gap-2">
              <Clock className={cn("h-3.5 w-3.5 flex-shrink-0", config.text)} />
              <span className={cn("text-xs truncate", config.text)}>
                {format(bookingDate, "d MMM, HH:mm", { locale: ru })} • {staffName}
              </span>
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}
