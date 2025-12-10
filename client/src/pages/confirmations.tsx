import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { Phone, User, MapPin, Clock, Calendar, CheckCircle2, XCircle, AlertCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { DateRangeSelector } from "@/components/date-range-selector";
import { BookingDetailDialog } from "@/components/booking-detail-dialog";
import { DateRange, DatePreset, DATE_PRESETS, formatDateForAPI, getDateRangeTimestamps } from "@/lib/date-utils";
import { BookingRecord, getBookingStatus } from "@shared/schema";
import { cn, maskPhone } from "@/lib/utils";

interface YClientsApiResponse<T> {
  success: boolean;
  data: T;
  meta?: { total_count?: number };
}

type ConfirmationStatus = 'waiting' | 'confirmed' | 'attended' | 'no-show';

function getConfirmationColor(status: ConfirmationStatus): string {
  switch (status) {
    case 'waiting':
      return 'bg-yellow-100 dark:bg-yellow-900/30 border-yellow-300 dark:border-yellow-700';
    case 'confirmed':
    case 'attended':
      return 'bg-green-100 dark:bg-green-900/30 border-green-300 dark:border-green-700';
    case 'no-show':
      return 'bg-red-100 dark:bg-red-900/30 border-red-300 dark:border-red-700';
    default:
      return 'bg-muted border-border';
  }
}

function getStatusBadgeVariant(status: ConfirmationStatus): { className: string; label: string; icon: typeof CheckCircle2 } {
  switch (status) {
    case 'waiting':
      return { 
        className: 'bg-yellow-500/20 text-yellow-700 dark:text-yellow-400 border-yellow-500/30', 
        label: 'Ожидает',
        icon: AlertCircle
      };
    case 'confirmed':
      return { 
        className: 'bg-green-500/20 text-green-700 dark:text-green-400 border-green-500/30', 
        label: 'Подтверждён',
        icon: CheckCircle2
      };
    case 'attended':
      return { 
        className: 'bg-green-500/20 text-green-700 dark:text-green-400 border-green-500/30', 
        label: 'Пришёл',
        icon: CheckCircle2
      };
    case 'no-show':
      return { 
        className: 'bg-red-500/20 text-red-700 dark:text-red-400 border-red-500/30', 
        label: 'Не пришёл',
        icon: XCircle
      };
    default:
      return { 
        className: 'bg-muted text-muted-foreground', 
        label: 'Неизвестно',
        icon: AlertCircle
      };
  }
}

export default function Confirmations() {
  const todayPreset = DATE_PRESETS.find(p => p.value === "today");
  const [dateRange, setDateRange] = useState<DateRange>(todayPreset?.getRange() || { from: new Date(), to: new Date() });
  const [selectedPreset, setSelectedPreset] = useState<DatePreset>("today");
  const [selectedBooking, setSelectedBooking] = useState<BookingRecord | null>(null);

  const { startDate, endDate } = getDateRangeTimestamps(dateRange);

  const { data: bookingsResponse, isLoading } = useQuery<YClientsApiResponse<BookingRecord[]>>({
    queryKey: ['/api/bookings', startDate, endDate, 'all'],
    queryFn: async () => {
      const queryParams = new URLSearchParams({
        start_date: startDate,
        end_date: endDate,
        count: '1000'
      });
      
      const response = await fetch(`/api/bookings?${queryParams.toString()}`);
      if (!response.ok) {
        throw new Error('Failed to fetch bookings');
      }
      return response.json();
    },
  });

  const { data: companiesResponse } = useQuery<{
    success: boolean;
    data: Array<{ id: number; title: string; publicTitle?: string; shortTitle?: string; city: string }>;
  }>({
    queryKey: ['/api/companies'],
    staleTime: 1000 * 60 * 10,
  });

  const companies = companiesResponse?.data || [];
  const companyMap = new Map(companies.map(c => [c.id, c.shortTitle || c.publicTitle || c.title]));

  const bookings = bookingsResponse?.data || [];

  const getStatus = (booking: BookingRecord): ConfirmationStatus => {
    return getBookingStatus(booking) as ConfirmationStatus;
  };

  const stats = {
    total: bookings.length,
    waiting: bookings.filter(b => getStatus(b) === 'waiting').length,
    confirmed: bookings.filter(b => getStatus(b) === 'confirmed').length,
    attended: bookings.filter(b => getStatus(b) === 'attended').length,
    noShow: bookings.filter(b => getStatus(b) === 'no-show').length,
  };

  const confirmedTotal = stats.confirmed + stats.attended;
  const confirmationRate = stats.total > 0 ? Math.round((confirmedTotal / stats.total) * 100) : 0;

  const handleDateRangeChange = (range: DateRange, preset?: DatePreset) => {
    setDateRange(range);
    setSelectedPreset(preset || "custom");
  };

  const sortedBookings = [...bookings].sort((a, b) => {
    const statusOrder: Record<ConfirmationStatus, number> = {
      'waiting': 0,
      'confirmed': 1,
      'attended': 2,
      'no-show': 3,
    };
    const statusA = getStatus(a);
    const statusB = getStatus(b);
    if (statusOrder[statusA] !== statusOrder[statusB]) {
      return statusOrder[statusA] - statusOrder[statusB];
    }
    return a.datetime - b.datetime;
  });

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold mb-2">Подтверждение</h1>
        <p className="text-muted-foreground">
          Отслеживание статусов подтверждения записей клиентов
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <DateRangeSelector
          value={dateRange}
          onChange={handleDateRangeChange}
          selectedPreset={selectedPreset}
        />
        <Badge variant="secondary" className="text-sm" data-testid="badge-total-records">
          Записей: {stats.total}
        </Badge>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
        <Card data-testid="card-stat-total">
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Всего записей</CardTitle>
            <Calendar className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.total}</div>
          </CardContent>
        </Card>

        <Card className="border-yellow-300 dark:border-yellow-700" data-testid="card-stat-waiting">
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-yellow-700 dark:text-yellow-400">Ожидают</CardTitle>
            <AlertCircle className="h-4 w-4 text-yellow-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-yellow-700 dark:text-yellow-400">{stats.waiting}</div>
          </CardContent>
        </Card>

        <Card className="border-green-300 dark:border-green-700" data-testid="card-stat-confirmed">
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-green-700 dark:text-green-400">Подтверждено</CardTitle>
            <CheckCircle2 className="h-4 w-4 text-green-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-green-700 dark:text-green-400">{confirmedTotal}</div>
            <p className="text-xs text-muted-foreground mt-1">
              {stats.confirmed} подтв. + {stats.attended} пришли
            </p>
          </CardContent>
        </Card>

        <Card className="border-red-300 dark:border-red-700" data-testid="card-stat-noshow">
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-red-700 dark:text-red-400">Не пришли</CardTitle>
            <XCircle className="h-4 w-4 text-red-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-red-700 dark:text-red-400">{stats.noShow}</div>
          </CardContent>
        </Card>

        <Card data-testid="card-stat-rate">
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Конверсия</CardTitle>
            <CheckCircle2 className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{confirmationRate}%</div>
            <p className="text-xs text-muted-foreground mt-1">подтверждено</p>
          </CardContent>
        </Card>
      </div>

      {isLoading ? (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {[...Array(6)].map((_, i) => (
            <Card key={i} className="animate-pulse">
              <CardContent className="p-4">
                <div className="h-4 bg-muted rounded w-3/4 mb-2" />
                <div className="h-3 bg-muted rounded w-1/2 mb-2" />
                <div className="h-3 bg-muted rounded w-1/3" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : sortedBookings.length === 0 ? (
        <Card>
          <CardContent className="p-8 text-center">
            <Calendar className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <h3 className="text-lg font-medium mb-2">Записей не найдено</h3>
            <p className="text-muted-foreground">
              За выбранный период записей нет
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {sortedBookings.map((booking) => {
            const status = getStatus(booking);
            const statusInfo = getStatusBadgeVariant(status);
            const StatusIcon = statusInfo.icon;
            const clientName = booking.client?.name || booking.clients?.[0]?.name || "Клиент не указан";
            const clientPhone = booking.client?.phone || booking.clients?.[0]?.phone || "";
            const bookingDate = new Date(booking.datetime * 1000);
            const branchName = companyMap.get(booking.company_id) || `Филиал ${booking.company_id}`;
            const serviceName = booking.services?.[0]?.title || "Услуга не указана";

            return (
              <Card
                key={booking.id}
                className={cn(
                  "cursor-pointer transition-all hover:shadow-md border-2",
                  getConfirmationColor(status)
                )}
                onClick={() => setSelectedBooking(booking)}
                data-testid={`card-booking-${booking.id}`}
              >
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <Badge className={cn("border", statusInfo.className)} data-testid={`badge-status-${booking.id}`}>
                      <StatusIcon className="h-3 w-3 mr-1" />
                      {statusInfo.label}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      #{booking.id}
                    </span>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <User className="h-4 w-4 text-muted-foreground shrink-0" />
                      <span className="font-medium truncate" data-testid={`text-client-name-${booking.id}`}>
                        {clientName}
                      </span>
                    </div>

                    {clientPhone && (
                      <div className="flex items-center gap-2">
                        <Phone className="h-4 w-4 text-muted-foreground shrink-0" />
                        <span className="text-sm font-mono text-muted-foreground" data-testid={`text-client-phone-${booking.id}`}>
                          {maskPhone(clientPhone)}
                        </span>
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-muted-foreground shrink-0" />
                      <span className="text-sm text-muted-foreground">
                        {format(bookingDate, "HH:mm", { locale: ru })}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {format(bookingDate, "d MMM", { locale: ru })}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <MapPin className="h-4 w-4 text-muted-foreground shrink-0" />
                      <span className="text-sm text-muted-foreground truncate" data-testid={`text-branch-${booking.id}`}>
                        {branchName}
                      </span>
                    </div>

                    <p className="text-xs text-muted-foreground truncate pt-1 border-t">
                      {serviceName}
                    </p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <BookingDetailDialog
        booking={selectedBooking}
        open={!!selectedBooking}
        onOpenChange={(open) => !open && setSelectedBooking(null)}
      />
    </div>
  );
}
