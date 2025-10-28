import { useQuery, useMutation } from "@tanstack/react-query";
import { StatCard } from "@/components/stat-card";
import { StatsLoadingSkeleton, TableLoadingSkeleton } from "@/components/loading-skeleton";
import { EmptyState } from "@/components/empty-state";
import { BookingsTable } from "@/components/bookings-table";
import { BookingDetailDialog } from "@/components/booking-detail-dialog";
import { DashboardStats, BookingRecord, YClientsApiResponse } from "@shared/schema";
import { Calendar, CheckCircle2, Users, TrendingUp, CalendarX, Download } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

// Helper: получить диапазон дат для вчерашнего дня (unix timestamps в секундах)
function getYesterdayRange(): { startDate: string; endDate: string } {
  const now = new Date();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const startDate = Math.floor(yesterday.getTime() / 1000);
  const endDate = startDate + 86400 - 1; // Конец дня (23:59:59)
  return { 
    startDate: startDate.toString(), 
    endDate: endDate.toString() 
  };
}

export default function Dashboard() {
  const [selectedBooking, setSelectedBooking] = useState<BookingRecord | null>(null);
  const { toast } = useToast();

  const { data: stats, isLoading: statsLoading } = useQuery<DashboardStats>({
    queryKey: ["/api/stats"],
  });

  // Получить записи за вчера
  const { startDate, endDate } = getYesterdayRange();
  const { data: yesterdayBookingsResponse, isLoading: bookingsLoading, refetch: refetchBookings } = useQuery<YClientsApiResponse<BookingRecord[]>>({
    queryKey: [`/api/bookings?start_date=${startDate}&end_date=${endDate}&count=1000`],
  });

  const yesterdayBookings = yesterdayBookingsResponse?.data || [];

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold mb-2">Панель управления</h1>
        <p className="text-muted-foreground">
          Обзор записей и статистика
        </p>
      </div>

      {statsLoading ? (
        <StatsLoadingSkeleton />
      ) : stats ? (
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
          <StatCard
            title="Всего записей"
            value={stats.totalBookings}
            icon={Calendar}
            testId="stat-total-bookings"
          />
          <StatCard
            title="Подтверждено"
            value={stats.confirmedBookings}
            icon={CheckCircle2}
            testId="stat-confirmed-bookings"
          />
          <StatCard
            title="Посещено"
            value={stats.attendedBookings}
            icon={Users}
            testId="stat-attended-bookings"
          />
          <StatCard
            title="Сегодня"
            value={stats.todayBookings}
            icon={TrendingUp}
            testId="stat-today-bookings"
          />
        </div>
      ) : null}

      <div>
        <div className="flex flex-wrap items-center justify-between gap-4 mb-4">
          <h2 className="text-xl font-semibold">Записи за вчера</h2>
          <BackfillButton onSuccess={() => {
            refetchBookings();
            toast({
              title: "Загрузка завершена",
              description: "Все записи за вчера успешно загружены",
            });
          }} />
        </div>
        {bookingsLoading ? (
          <TableLoadingSkeleton />
        ) : yesterdayBookings && yesterdayBookings.length > 0 ? (
          <BookingsTable
            bookings={yesterdayBookings}
            onViewDetails={setSelectedBooking}
          />
        ) : (
          <EmptyState
            icon={CalendarX}
            title="Записи за вчера не найдены"
            description="Нажмите кнопку 'Загрузить все записи' чтобы получить данные из YClients API"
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

// Компонент кнопки для загрузки всех записей за вчера
function BackfillButton({ onSuccess }: { onSuccess: () => void }) {
  const { toast } = useToast();

  const backfillMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest("GET", "/api/bookings/backfill-yesterday");
      return response.json();
    },
    onSuccess: (data) => {
      console.log("Backfill result:", data);
      // Invalidate all /api/bookings queries by checking all segments in queryKey
      queryClient.invalidateQueries({ 
        predicate: (query) => {
          return query.queryKey.some((segment) => 
            typeof segment === 'string' && segment.startsWith('/api/bookings')
          );
        }
      });
      queryClient.invalidateQueries({ queryKey: ["/api/stats"] });
      onSuccess();
    },
    onError: (error: any) => {
      console.error("Backfill error:", error);
      toast({
        title: "Ошибка загрузки",
        description: error.message || "Не удалось загрузить записи",
        variant: "destructive",
      });
    },
  });

  return (
    <Button
      onClick={() => backfillMutation.mutate()}
      disabled={backfillMutation.isPending}
      data-testid="button-backfill-yesterday"
    >
      <Download className="h-4 w-4 mr-2" />
      {backfillMutation.isPending ? "Загрузка..." : "Загрузить все записи"}
    </Button>
  );
}
