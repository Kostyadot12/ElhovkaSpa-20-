import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { BookingStatusBadge } from "./booking-status-badge";
import { BookingRecord, getBookingStatus } from "@shared/schema";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { cn, maskPhone } from "@/lib/utils";
import { ExternalLink } from "lucide-react";

interface BookingsTableProps {
  bookings: BookingRecord[];
  onViewDetails?: (booking: BookingRecord) => void;
  companyId?: string;
}

export function BookingsTable({ bookings, onViewDetails, companyId }: BookingsTableProps) {
  if (bookings.length === 0) {
    return (
      <div className="border rounded-lg p-12 text-center">
        <p className="text-muted-foreground">Записи не найдены</p>
      </div>
    );
  }

  // Функция для открытия записи в YClients CRM
  const openInYClients = (recordId: number, bookingDate: Date, e: React.MouseEvent) => {
    e.stopPropagation(); // Не открывать модал деталей
    if (!companyId) return;
    const date = format(bookingDate, 'yyyy-MM-dd');
    const url = `https://yclients.com/timetable/${companyId}#main_date=${date}&open_modal_by_record_id=${recordId}`;
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  return (
    <div className="border rounded-lg overflow-hidden">
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="font-semibold text-xs uppercase tracking-wider">Статус</TableHead>
              <TableHead className="font-semibold text-xs uppercase tracking-wider">Клиент</TableHead>
              <TableHead className="font-semibold text-xs uppercase tracking-wider">Дата</TableHead>
              <TableHead className="font-semibold text-xs uppercase tracking-wider">Время</TableHead>
              <TableHead className="font-semibold text-xs uppercase tracking-wider">Сотрудник</TableHead>
              <TableHead className="font-semibold text-xs uppercase tracking-wider">Услуги</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {bookings.map((booking) => {
              const status = getBookingStatus(booking);
              const clientName = booking.client?.name || booking.clients?.[0]?.name || "—";
              const clientInitials = clientName !== "—" ? clientName.split(" ").map(n => n[0]).join("").toUpperCase().slice(0, 2) : "?";
              const bookingDate = new Date(booking.datetime * 1000);
              const staffInitials = booking.staff?.name.split(" ").map(n => n[0]).join("").toUpperCase().slice(0, 2) || "??";
              const totalCost = booking.services?.reduce((sum, s) => sum + (s.cost || 0), 0) || 0;
              
              // Payment type color coding
              const paymentType = booking.payment_type || 'cash';
              const paymentBgClass = {
                cash: "bg-green-50 dark:bg-green-950/20",
                subscription: "bg-amber-100/60 dark:bg-amber-950/40",
                mixed: "bg-orange-50 dark:bg-orange-950/20",
                unpaid: "bg-red-50 dark:bg-red-950/20",
              }[paymentType];

              const handleRowClick = () => onViewDetails?.(booking);
              const handleKeyDown = (e: React.KeyboardEvent) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  handleRowClick();
                }
              };

              return (
                <TableRow 
                  key={booking.id} 
                  className={cn("hover-elevate cursor-pointer focus-visible:ring-2 focus-visible:ring-primary", paymentBgClass)} 
                  onClick={handleRowClick}
                  onKeyDown={handleKeyDown}
                  tabIndex={0}
                  role="button"
                  aria-label={`Открыть детали записи ${clientName} на ${format(bookingDate, "d MMMM HH:mm", { locale: ru })}`}
                  data-testid={`row-booking-${booking.id}`}
                >
                  <TableCell>
                    <div className="flex items-center gap-2">
                      {companyId && (
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={(e) => openInYClients(booking.id, bookingDate, e)}
                          className="h-7 w-7 shrink-0"
                          data-testid={`button-open-crm-${booking.id}`}
                          aria-label="Открыть в YClients CRM"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                        </Button>
                      )}
                      <BookingStatusBadge status={status} />
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar className="h-8 w-8 shrink-0">
                        <AvatarFallback className="bg-primary/10 text-primary text-xs">
                          {clientInitials}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="font-medium truncate" data-testid={`text-client-${booking.id}`}>
                          {clientName}
                        </p>
                        {booking.client?.phone && (
                          <p className="text-xs text-muted-foreground font-mono">
                            {maskPhone(booking.client.phone)}
                          </p>
                        )}
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-sm" data-testid={`text-date-${booking.id}`}>
                    {format(bookingDate, "dd.MM.yyyy", { locale: ru })}
                  </TableCell>
                  <TableCell className="font-mono text-sm" data-testid={`text-time-${booking.id}`}>
                    {format(bookingDate, "HH:mm")}
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2 min-w-0">
                      <Avatar className="h-6 w-6 shrink-0">
                        <AvatarImage src={booking.staff?.avatar} />
                        <AvatarFallback className="text-xs bg-muted">
                          {staffInitials}
                        </AvatarFallback>
                      </Avatar>
                      <span className="text-sm truncate">{booking.staff?.name || "—"}</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="min-w-0">
                      <p className="text-sm truncate">
                        {booking.services?.[0]?.title || "—"}
                      </p>
                      {booking.services && booking.services.length > 1 && (
                        <p className="text-xs text-muted-foreground">
                          +{booking.services.length - 1} ещё
                        </p>
                      )}
                      {totalCost > 0 && (
                        <p className="text-xs font-medium font-mono mt-0.5">
                          {totalCost} ₽
                        </p>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
