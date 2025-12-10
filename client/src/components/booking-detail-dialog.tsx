import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { BookingStatusBadge } from "./booking-status-badge";
import { BookingRecord, getBookingStatus } from "@shared/schema";
import { Calendar, Clock, User, Phone, Mail, MessageSquare, Banknote, Check, X, CalendarClock, Loader2 } from "lucide-react";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { Separator } from "@/components/ui/separator";
import { maskPhone } from "@/lib/utils";
import { useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { RescheduleDialog } from "./reschedule-dialog";

interface BookingDetailDialogProps {
  booking: BookingRecord | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function BookingDetailDialog({ booking, open, onOpenChange }: BookingDetailDialogProps) {
  const { toast } = useToast();
  const [rescheduleOpen, setRescheduleOpen] = useState(false);

  const updateStatusMutation = useMutation({
    mutationFn: async ({ attendance }: { attendance: number }) => {
      if (!booking) throw new Error("No booking selected");
      const response = await apiRequest("PUT", `/api/bookings/${booking.id}/status`, {
        attendance,
        company_id: booking.company_id,
      });
      return response.json();
    },
    onSuccess: (data, variables) => {
      const statusLabels: Record<number, string> = {
        2: "Подтверждено",
        "-1": "Не придёт",
        1: "Пришёл",
        0: "Ожидание",
      };
      toast({
        title: "Статус обновлён",
        description: `Запись помечена как "${statusLabels[variables.attendance]}"`,
      });
      queryClient.invalidateQueries({ queryKey: ['/api/bookings'] });
      onOpenChange(false);
    },
    onError: (error: Error) => {
      toast({
        title: "Ошибка",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  if (!booking) return null;

  const status = getBookingStatus(booking);
  const clientName = booking.client?.name || booking.clients?.[0]?.name || "Клиент не указан";
  const client = booking.client || booking.clients?.[0];
  const clientInitials = clientName.split(" ").map(n => n[0]).join("").toUpperCase().slice(0, 2);
  const bookingDate = new Date(booking.datetime * 1000);
  const staffInitials = booking.staff?.name.split(" ").map(n => n[0]).join("").toUpperCase().slice(0, 2) || "??";
  const totalCost = booking.services?.reduce((sum, s) => sum + (s.cost || 0), 0) || 0;

  const isLoading = updateStatusMutation.isPending;

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto" data-testid="dialog-booking-details">
          <DialogHeader>
            <div className="flex items-start justify-between gap-4">
              <DialogTitle className="text-2xl">Детали записи #{booking.id}</DialogTitle>
              <BookingStatusBadge status={status} />
            </div>
          </DialogHeader>

          {/* Action Buttons */}
          <div className="flex flex-wrap gap-2 p-3 bg-muted/50 rounded-lg">
            <Button
              size="sm"
              variant="outline"
              className="flex-1 min-w-[120px] border-green-500 text-green-600 hover:bg-green-50 dark:hover:bg-green-950"
              onClick={() => updateStatusMutation.mutate({ attendance: 2 })}
              disabled={isLoading || status === 'confirmed'}
              data-testid="button-confirm-booking"
            >
              {isLoading ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <Check className="h-4 w-4 mr-2" />
              )}
              Подтвердил
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="flex-1 min-w-[120px] border-red-500 text-red-600 hover:bg-red-50 dark:hover:bg-red-950"
              onClick={() => updateStatusMutation.mutate({ attendance: -1 })}
              disabled={isLoading || status === 'no-show'}
              data-testid="button-noshow-booking"
            >
              {isLoading ? (
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
              ) : (
                <X className="h-4 w-4 mr-2" />
              )}
              Не придёт
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="flex-1 min-w-[120px]"
              onClick={() => setRescheduleOpen(true)}
              disabled={isLoading}
              data-testid="button-reschedule-booking"
            >
              <CalendarClock className="h-4 w-4 mr-2" />
              Перенести
            </Button>
          </div>

          <div className="space-y-6">
            {/* Client Information */}
            <div>
              <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-3">
                Информация о клиенте
              </h3>
              <div className="flex items-start gap-4">
                <Avatar className="h-16 w-16 shrink-0">
                  <AvatarFallback className="bg-primary/10 text-primary text-lg">
                    {clientInitials}
                  </AvatarFallback>
                </Avatar>
                <div className="space-y-2 flex-1">
                  <p className="font-semibold text-lg" data-testid="text-client-name">
                    {clientName}
                  </p>
                  {client && (
                    <div className="space-y-1">
                      {client.phone && (
                        <div className="flex items-center gap-2 text-sm text-muted-foreground">
                          <Phone className="h-4 w-4" />
                          <span className="font-mono">{maskPhone(client.phone)}</span>
                        </div>
                      )}
                      {client.email && (
                        <div className="flex items-center gap-2 text-sm text-muted-foreground">
                          <Mail className="h-4 w-4" />
                          <span>{client.email}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <Separator />

            {/* Booking Date & Time */}
            <div>
              <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-3">
                Дата и время
              </h3>
              <div className="grid gap-3">
                <div className="flex items-center gap-3">
                  <Calendar className="h-5 w-5 text-muted-foreground" />
                  <div>
                    <p className="font-medium" data-testid="text-booking-date">
                      {format(bookingDate, "EEEE, d MMMM yyyy", { locale: ru })}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Создано: {booking.create_date}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Clock className="h-5 w-5 text-muted-foreground" />
                  <div>
                    <p className="font-medium font-mono" data-testid="text-booking-time">
                      {format(bookingDate, "HH:mm")}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      Длительность: {booking.seance_length} минут
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <Separator />

            {/* Staff Information */}
            <div>
              <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-3">
                Сотрудник
              </h3>
              <div className="flex items-center gap-3">
                <Avatar className="h-12 w-12">
                  <AvatarImage src={booking.staff?.avatar || booking.staff?.avatar_big} />
                  <AvatarFallback className="bg-muted text-sm">
                    {staffInitials}
                  </AvatarFallback>
                </Avatar>
                <div>
                  <p className="font-medium" data-testid="text-staff-name">
                    {booking.staff?.name || "Не указан"}
                  </p>
                  {booking.staff?.specialization && (
                    <p className="text-sm text-muted-foreground">
                      {booking.staff.specialization}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <Separator />

            {/* Services */}
            {booking.services && booking.services.length > 0 && (
              <>
                <div>
                  <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-3">
                    Услуги
                  </h3>
                  <div className="space-y-3">
                    {booking.services.map((service, idx) => (
                      <div
                        key={idx}
                        className="flex justify-between items-start gap-4 p-3 rounded-lg bg-muted/50"
                        data-testid={`service-${idx}`}
                      >
                        <div className="flex-1">
                          <p className="font-medium">{service.title}</p>
                          {service.amount && service.amount > 1 && (
                            <p className="text-sm text-muted-foreground">
                              Количество: {service.amount}
                            </p>
                          )}
                        </div>
                        <div className="text-right">
                          {service.cost !== undefined && (
                            <p className="font-semibold font-mono">
                              {service.cost} ₽
                            </p>
                          )}
                          {service.discount && service.discount > 0 && (
                            <p className="text-sm text-muted-foreground">
                              Скидка: {service.discount}%
                            </p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                  {totalCost > 0 && (
                    <div className="flex items-center justify-between mt-4 pt-3 border-t">
                      <div className="flex items-center gap-2 text-muted-foreground">
                        <Banknote className="h-5 w-5" />
                        <span className="font-medium">Итого:</span>
                      </div>
                      <p className="text-xl font-bold font-mono" data-testid="text-total-cost">
                        {totalCost} ₽
                      </p>
                    </div>
                  )}
                </div>
                <Separator />
              </>
            )}

            {/* Comment */}
            {booking.comment && (
              <div>
                <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-3">
                  Комментарий
                </h3>
                <div className="flex items-start gap-3 p-4 rounded-lg bg-muted/50">
                  <MessageSquare className="h-5 w-5 text-muted-foreground shrink-0 mt-0.5" />
                  <p className="text-sm" data-testid="text-comment">
                    {booking.comment}
                  </p>
                </div>
              </div>
            )}

            {/* Additional Info */}
            <div>
              <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-3">
                Дополнительная информация
              </h3>
              <div className="grid gap-2 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Онлайн запись:</span>
                  <span className="font-medium">{booking.online ? "Да" : "Нет"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">ID визита:</span>
                  <span className="font-mono">{booking.visit_id || "—"}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">ID компании:</span>
                  <span className="font-mono">{booking.company_id}</span>
                </div>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <RescheduleDialog
        booking={booking}
        open={rescheduleOpen}
        onOpenChange={setRescheduleOpen}
        onSuccess={() => {
          setRescheduleOpen(false);
          onOpenChange(false);
        }}
      />
    </>
  );
}
