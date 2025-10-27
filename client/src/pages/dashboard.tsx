import { useQuery } from "@tanstack/react-query";
import { StatCard } from "@/components/stat-card";
import { StatsLoadingSkeleton, TableLoadingSkeleton } from "@/components/loading-skeleton";
import { EmptyState } from "@/components/empty-state";
import { BookingsTable } from "@/components/bookings-table";
import { BookingDetailDialog } from "@/components/booking-detail-dialog";
import { DashboardStats, BookingRecord } from "@shared/schema";
import { Calendar, CheckCircle2, Users, TrendingUp, CalendarX } from "lucide-react";
import { useState } from "react";

export default function Dashboard() {
  const [selectedBooking, setSelectedBooking] = useState<BookingRecord | null>(null);

  const { data: stats, isLoading: statsLoading } = useQuery<DashboardStats>({
    queryKey: ["/api/stats"],
  });

  const { data: recentBookings, isLoading: bookingsLoading } = useQuery<BookingRecord[]>({
    queryKey: ["/api/bookings/recent"],
  });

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
        <h2 className="text-xl font-semibold mb-4">Последние записи</h2>
        {bookingsLoading ? (
          <TableLoadingSkeleton />
        ) : recentBookings && recentBookings.length > 0 ? (
          <BookingsTable
            bookings={recentBookings}
            onViewDetails={setSelectedBooking}
          />
        ) : (
          <EmptyState
            icon={CalendarX}
            title="Записи не найдены"
            description="В системе пока нет записей клиентов"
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
