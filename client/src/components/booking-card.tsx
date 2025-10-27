import { Card, CardContent, CardHeader, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { BookingStatusBadge } from "./booking-status-badge";
import { BookingRecord, getBookingStatus } from "@shared/schema";
import { Calendar, Clock, User, MessageSquare, Eye } from "lucide-react";
import { format } from "date-fns";
import { ru } from "date-fns/locale";

interface BookingCardProps {
  booking: BookingRecord;
  onViewDetails?: (booking: BookingRecord) => void;
}

export function BookingCard({ booking, onViewDetails }: BookingCardProps) {
  const status = getBookingStatus(booking);
  const clientName = booking.client?.name || booking.clients?.[0]?.name || "Клиент не указан";
  const clientInitials = clientName.split(" ").map(n => n[0]).join("").toUpperCase().slice(0, 2);
  const bookingDate = new Date(booking.datetime * 1000);
  const staffInitials = booking.staff?.name.split(" ").map(n => n[0]).join("").toUpperCase().slice(0, 2) || "??";

  return (
    <Card className="overflow-visible hover-elevate transition-shadow" data-testid={`card-booking-${booking.id}`}>
      <CardHeader className="flex flex-row items-start justify-between gap-4 space-y-0 pb-3">
        <div className="flex items-center gap-3 min-w-0">
          <Avatar className="h-10 w-10 shrink-0">
            <AvatarFallback className="bg-primary/10 text-primary text-sm font-medium">
              {clientInitials}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0">
            <h3 className="font-semibold text-base truncate" data-testid={`text-client-name-${booking.id}`}>
              {clientName}
            </h3>
            <p className="text-xs text-muted-foreground font-mono">ID: {booking.id}</p>
          </div>
        </div>
        <BookingStatusBadge status={status} />
      </CardHeader>
      
      <CardContent className="space-y-3">
        <div className="grid gap-2">
          <div className="flex items-center gap-2 text-sm">
            <Calendar className="h-4 w-4 text-muted-foreground shrink-0" />
            <span data-testid={`text-date-${booking.id}`}>
              {format(bookingDate, "d MMMM yyyy", { locale: ru })}
            </span>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <Clock className="h-4 w-4 text-muted-foreground shrink-0" />
            <span data-testid={`text-time-${booking.id}`}>
              {format(bookingDate, "HH:mm")}
              <span className="text-muted-foreground ml-1">
                ({booking.seance_length} мин)
              </span>
            </span>
          </div>
          <div className="flex items-center gap-2 text-sm">
            <User className="h-4 w-4 text-muted-foreground shrink-0" />
            <div className="flex items-center gap-2 min-w-0">
              <Avatar className="h-5 w-5 shrink-0">
                <AvatarImage src={booking.staff?.avatar} />
                <AvatarFallback className="text-xs bg-muted">
                  {staffInitials}
                </AvatarFallback>
              </Avatar>
              <span className="truncate">{booking.staff?.name || "Не указан"}</span>
            </div>
          </div>
        </div>

        {booking.services && booking.services.length > 0 && (
          <div className="border-t pt-3">
            <p className="text-xs text-muted-foreground mb-2">Услуги:</p>
            <div className="space-y-1">
              {booking.services.slice(0, 2).map((service, idx) => (
                <div key={idx} className="flex justify-between items-start gap-2 text-sm">
                  <span className="truncate">{service.title}</span>
                  <span className="font-medium shrink-0 font-mono">
                    {service.cost ? `${service.cost} ₽` : "—"}
                  </span>
                </div>
              ))}
              {booking.services.length > 2 && (
                <p className="text-xs text-muted-foreground">
                  +{booking.services.length - 2} ещё
                </p>
              )}
            </div>
          </div>
        )}

        {booking.comment && (
          <div className="flex items-start gap-2 text-sm border-t pt-3">
            <MessageSquare className="h-4 w-4 text-muted-foreground shrink-0 mt-0.5" />
            <p className="text-muted-foreground line-clamp-2">{booking.comment}</p>
          </div>
        )}
      </CardContent>

      <CardFooter className="border-t pt-4">
        <Button
          variant="outline"
          size="sm"
          className="w-full gap-2"
          onClick={() => onViewDetails?.(booking)}
          data-testid={`button-view-details-${booking.id}`}
        >
          <Eye className="h-4 w-4" />
          Подробнее
        </Button>
      </CardFooter>
    </Card>
  );
}
