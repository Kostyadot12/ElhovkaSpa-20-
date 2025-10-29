import { useQuery, useMutation } from "@tanstack/react-query";
import { StatCard } from "@/components/stat-card";
import { StatsLoadingSkeleton, TableLoadingSkeleton } from "@/components/loading-skeleton";
import { EmptyState } from "@/components/empty-state";
import { BookingsTable } from "@/components/bookings-table";
import { BookingDetailDialog } from "@/components/booking-detail-dialog";
import { DashboardStats, BookingRecord, YClientsApiResponse } from "@shared/schema";
import { Calendar as CalendarIcon, CheckCircle2, Users, CalendarX, Download, RefreshCw, CreditCard, Ticket, DollarSign, AlertCircle, UserX, XCircle } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Badge } from "@/components/ui/badge";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { ru } from "date-fns/locale";

// Helper: форматировать дату для API (YYYY-MM-DD)
function formatDateForAPI(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Helper: получить диапазон дат для выбранного дня (unix timestamps в секундах)
function getDateRange(date: Date): { startDate: string; endDate: string } {
  const startDate = Math.floor(date.getTime() / 1000);
  const endDate = startDate + 86400 - 1; // Конец дня (23:59:59)
  return { 
    startDate: startDate.toString(), 
    endDate: endDate.toString() 
  };
}

// Helper: получить вчерашнюю дату
function getYesterdayDate(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
}

// Helper: получить полную стоимость услуг (для subscription берем first_cost)
function getServicesCost(booking: BookingRecord): number {
  if (!booking.services || booking.services.length === 0) return 0;
  
  return booking.services.reduce((total, service) => {
    const cost = service.first_cost ?? service.cost ?? 0;
    return total + cost;
  }, 0);
}

// Helper: получить стоимость услуг, оплаченных абонементом (cost_to_pay = 0)
function getSubscriptionServicesCost(booking: BookingRecord): number {
  if (!booking.services || booking.services.length === 0) return 0;
  
  return booking.services.reduce((total, service) => {
    // Если услуга оплачена абонементом (cost_to_pay = 0), берем ее полную стоимость
    if (service.cost_to_pay === 0) {
      const cost = service.first_cost ?? service.cost ?? 0;
      return total + cost;
    }
    return total;
  }, 0);
}

export default function Dashboard() {
  const [selectedDate, setSelectedDate] = useState<Date>(getYesterdayDate());
  const [selectedBooking, setSelectedBooking] = useState<BookingRecord | null>(null);
  const { toast } = useToast();

  // Получить записи за выбранную дату
  const { startDate, endDate } = getDateRange(selectedDate);
  const { data: bookingsResponse, isLoading: bookingsLoading, refetch: refetchBookings } = useQuery<YClientsApiResponse<BookingRecord[]>>({
    queryKey: [`/api/bookings?start_date=${startDate}&end_date=${endDate}&count=1000`],
  });

  const bookings = bookingsResponse?.data || [];

  // Вычислить статистику за выбранную дату из загруженных записей
  // YClients attendance: 0=waiting, 1=attended, 2=no-show, -1=cancelled
  const dateStats = {
    totalBookings: bookings.length,
    confirmedBookings: bookings.filter(b => b.attendance === 0 && b.confirmed === 1).length,
    attendedBookings: bookings.filter(b => b.attendance === 1).length,
    noShowBookings: bookings.filter(b => b.attendance === 2).length,
    cancelledBookings: bookings.filter(b => b.attendance === -1 || b.deleted).length,
    // Payment statistics
    subscriptionBookings: bookings.filter(b => b.payment_type === 'subscription').length,
    cashBookings: bookings.filter(b => b.payment_type === 'cash').length,
    mixedBookings: bookings.filter(b => b.payment_type === 'mixed').length,
    unpaidBookings: bookings.filter(b => b.payment_type === 'unpaid').length,
    // Выручка реальными деньгами (наличные/карта) - payment_amount уже в рублях
    totalCashRevenue: bookings
      .filter(b => b.payment_type === 'cash' || b.payment_type === 'mixed')
      .reduce((sum, b) => sum + (b.payment_amount || 0), 0),
    // Выручка по абонементам (стоимость услуг с cost_to_pay = 0) - first_cost уже в рублях
    totalSubscriptionRevenue: bookings
      .filter(b => b.payment_type === 'subscription' || b.payment_type === 'mixed')
      .reduce((sum, b) => sum + getSubscriptionServicesCost(b), 0),
    // Общая выручка (деньги + абонементы)
    totalRevenue: 0, // будет вычислено ниже
    // Не пришли - payment_amount уже в рублях
    totalUnpaidAmount: bookings
      .filter(b => b.payment_type === 'unpaid')
      .reduce((sum, b) => sum + (b.payment_amount || 0), 0),
  };
  
  // Вычислить общую выручку
  dateStats.totalRevenue = dateStats.totalCashRevenue + dateStats.totalSubscriptionRevenue;

  // Статистика посещаемости (только для пришедших клиентов, attendance = 1)
  const attendedBookings = bookings.filter(b => b.attendance === 1);
  const attendedWithSubscription = attendedBookings.filter(b => b.payment_type === 'subscription').length;
  const attendedWithCash = attendedBookings.filter(b => b.payment_type === 'cash' || b.payment_type === 'mixed').length;
  const attendedTotal = attendedBookings.length;
  
  const attendanceStats = {
    total: attendedTotal,
    subscriptionCount: attendedWithSubscription,
    cashCount: attendedWithCash,
    subscriptionPercent: attendedTotal > 0 ? Math.round((attendedWithSubscription / attendedTotal) * 100) : 0,
    cashPercent: attendedTotal > 0 ? Math.round((attendedWithCash / attendedTotal) * 100) : 0,
  };

  // Проверить статус загрузки записей за выбранную дату
  const dateString = formatDateForAPI(selectedDate);
  const { data: dateStatus, refetch: refetchStatus } = useQuery<{
    success: boolean;
    hasData: boolean;
    count: number;
    dateString: string;
  }>({
    queryKey: [`/api/bookings/date-status?date=${dateString}`],
  });

  const hasData = dateStatus?.hasData ?? false;
  const loadedCount = dateStatus?.count ?? 0;

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold mb-2">Панель управления</h1>
        <p className="text-muted-foreground">
          Обзор записей и статистика
        </p>
      </div>

      {bookingsLoading ? (
        <StatsLoadingSkeleton />
      ) : (
        <>
          <div>
            <h2 className="text-lg font-semibold mb-3">Статус записей</h2>
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-5">
              <StatCard
                title="Всего записей"
                value={dateStats.totalBookings}
                icon={CalendarIcon}
                testId="stat-total-bookings"
              />
              <StatCard
                title="Подтверждено"
                value={dateStats.confirmedBookings}
                icon={CheckCircle2}
                testId="stat-confirmed-bookings"
              />
              <StatCard
                title="Посещено"
                value={dateStats.attendedBookings}
                icon={Users}
                testId="stat-attended-bookings"
              />
              <StatCard
                title="Не пришли"
                value={dateStats.noShowBookings}
                icon={UserX}
                testId="stat-no-show-bookings"
              />
              <StatCard
                title="Отменено"
                value={dateStats.cancelledBookings}
                icon={XCircle}
                testId="stat-cancelled-bookings"
              />
            </div>
          </div>
          
          <div>
            <h2 className="text-lg font-semibold mb-3">Анализ платежей</h2>
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              <StatCard
                title="По абонементам"
                value={dateStats.subscriptionBookings}
                icon={Ticket}
                testId="stat-subscription-bookings"
              />
              <StatCard
                title="За деньги"
                value={dateStats.cashBookings}
                icon={CreditCard}
                testId="stat-cash-bookings"
              />
              <StatCard
                title="Не оплачено"
                value={dateStats.unpaidBookings}
                icon={AlertCircle}
                testId="stat-unpaid-bookings"
              />
            </div>
          </div>

          <div>
            <h2 className="text-lg font-semibold mb-3">Выручка</h2>
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              <StatCard
                title="Наличные/карта (руб)"
                value={Math.round(dateStats.totalCashRevenue).toLocaleString('ru-RU')}
                icon={CreditCard}
                testId="stat-cash-revenue"
              />
              <StatCard
                title="По абонементам (руб)"
                value={Math.round(dateStats.totalSubscriptionRevenue).toLocaleString('ru-RU')}
                icon={Ticket}
                testId="stat-subscription-revenue"
              />
              <StatCard
                title="Общая выручка (руб)"
                value={Math.round(dateStats.totalRevenue).toLocaleString('ru-RU')}
                icon={DollarSign}
                testId="stat-total-revenue"
              />
              <StatCard
                title="Не пришли (руб)"
                description="Клиенты записались, но не явились (no-show)"
                value={Math.round(dateStats.totalUnpaidAmount).toLocaleString('ru-RU')}
                icon={AlertCircle}
                testId="stat-unpaid-amount"
              />
            </div>
          </div>

          <div>
            <h2 className="text-lg font-semibold mb-3">Анализ посещений</h2>
            <p className="text-sm text-muted-foreground mb-3">Процентное соотношение по типам оплаты среди пришедших клиентов</p>
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              <StatCard
                title="Оплатили по абонементу"
                description={`${attendanceStats.subscriptionCount} из ${attendanceStats.total} клиентов`}
                value={`${attendanceStats.subscriptionPercent}%`}
                icon={Ticket}
                testId="stat-attended-subscription-percent"
              />
              <StatCard
                title="Оплатили деньгами"
                description={`${attendanceStats.cashCount} из ${attendanceStats.total} клиентов`}
                value={`${attendanceStats.cashPercent}%`}
                icon={CreditCard}
                testId="stat-attended-cash-percent"
              />
              <StatCard
                title="Всего посетило"
                description="Клиенты с attendance = 1"
                value={attendanceStats.total}
                icon={Users}
                testId="stat-attended-total"
              />
            </div>
          </div>
        </>
      )}

      <div>
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <div className="flex items-center gap-3">
            <h2 className="text-xl font-semibold">Записи за дату</h2>
            <DatePicker 
              date={selectedDate} 
              onDateChange={setSelectedDate}
            />
            {hasData && (
              <Badge variant="secondary" data-testid="badge-loaded-count">
                Загружено: {loadedCount}
              </Badge>
            )}
          </div>
          <LoadBookingsButton 
            date={dateString}
            hasData={hasData}
            onSuccess={() => {
              refetchBookings();
              refetchStatus();
              queryClient.invalidateQueries({ queryKey: ["/api/stats"] });
              toast({
                title: "Загрузка завершена",
                description: `Записи за ${format(selectedDate, "d MMMM yyyy", { locale: ru })} успешно загружены`,
              });
            }} 
          />
        </div>
        {bookingsLoading ? (
          <TableLoadingSkeleton />
        ) : bookings && bookings.length > 0 ? (
          <BookingsTable
            bookings={bookings}
            onViewDetails={setSelectedBooking}
          />
        ) : (
          <EmptyState
            icon={CalendarX}
            title={`Записи за ${format(selectedDate, "d MMMM yyyy", { locale: ru })} не найдены`}
            description={
              hasData 
                ? "Записи за эту дату уже загружены, но их нет в системе" 
                : "Нажмите кнопку 'Загрузить записи' чтобы получить данные из YClients API"
            }
          />
        )}
      </div>

      <BookingDetailDialog
        booking={selectedBooking}
        open={!!selectedBooking}
        onOpenChange={(open) => !open && setSelectedBooking(null)}
      />
    </div>
  );
}

// Компонент date picker
function DatePicker({ date, onDateChange }: { date: Date; onDateChange: (date: Date) => void }) {
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className="justify-start text-left font-normal"
          data-testid="button-date-picker"
        >
          <CalendarIcon className="mr-2 h-4 w-4" />
          {format(date, "d MMMM yyyy", { locale: ru })}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={date}
          onSelect={(newDate) => {
            if (newDate) {
              onDateChange(newDate);
              setOpen(false);
            }
          }}
          initialFocus
          locale={ru}
        />
      </PopoverContent>
    </Popover>
  );
}

// Компонент кнопки для загрузки записей за выбранную дату
function LoadBookingsButton({ 
  date, 
  hasData, 
  onSuccess 
}: { 
  date: string; 
  hasData: boolean; 
  onSuccess: () => void 
}) {
  const { toast } = useToast();

  const loadMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("POST", "/api/bookings/backfill-date", {
        date,
      });
      return response.json();
    },
    onSuccess: (data) => {
      console.log("Load result:", data);
      // Invalidate all /api/bookings queries
      queryClient.invalidateQueries({ 
        predicate: (query) => {
          return query.queryKey.some((segment) => 
            typeof segment === 'string' && segment.startsWith('/api/bookings')
          );
        }
      });
      onSuccess();
    },
    onError: (error: any) => {
      console.error("Load error:", error);
      toast({
        title: "Ошибка загрузки",
        description: error.message || "Не удалось загрузить записи",
        variant: "destructive",
      });
    },
  });

  return (
    <Button
      onClick={() => loadMutation.mutate()}
      disabled={loadMutation.isPending}
      variant={hasData ? "outline" : "default"}
      data-testid={hasData ? "button-refresh-bookings" : "button-load-bookings"}
    >
      {hasData ? (
        <>
          <RefreshCw className="h-4 w-4 mr-2" />
          {loadMutation.isPending ? "Обновление..." : "Обновить записи"}
        </>
      ) : (
        <>
          <Download className="h-4 w-4 mr-2" />
          {loadMutation.isPending ? "Загрузка..." : "Загрузить записи"}
        </>
      )}
    </Button>
  );
}
