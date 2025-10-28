import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { BookingFiltersComponent } from "@/components/booking-filters";
import { BookingsTable } from "@/components/bookings-table";
import { BookingCard } from "@/components/booking-card";
import { BookingDetailDialog } from "@/components/booking-detail-dialog";
import { EmptyState } from "@/components/empty-state";
import { TableLoadingSkeleton, CardsLoadingSkeleton } from "@/components/loading-skeleton";
import { Button } from "@/components/ui/button";
import { BookingFilters, BookingRecord, YClientsApiResponse, Staff } from "@shared/schema";
import { Calendar as CalendarIcon, LayoutGrid, Table, CalendarX } from "lucide-react";

type ViewMode = "table" | "grid";

export default function Bookings() {
  const [viewMode, setViewMode] = useState<ViewMode>("table");
  const [selectedBooking, setSelectedBooking] = useState<BookingRecord | null>(null);
  const [filters, setFilters] = useState<BookingFilters>({
    page: 1,
    count: 50,
  });

  const buildQueryKey = () => {
    const params = new URLSearchParams();
    if (filters.startDate) params.append("start_date", filters.startDate);
    if (filters.endDate) params.append("end_date", filters.endDate);
    if (filters.staffId) params.append("staff_id", filters.staffId.toString());
    if (filters.status && filters.status !== "all") params.append("status", filters.status);
    params.append("page", (filters.page || 1).toString());
    params.append("count", (filters.count || 50).toString());
    
    const queryString = params.toString();
    return queryString ? [`/api/bookings?${queryString}`] : ["/api/bookings"];
  };

  const { data: bookingsResponse, isLoading: bookingsLoading } = useQuery<YClientsApiResponse<BookingRecord[]>>({
    queryKey: buildQueryKey(),
  });

  const { data: staffResponse } = useQuery<YClientsApiResponse<Staff[]>>({
    queryKey: ["/api/staff"],
  });

  const bookings = bookingsResponse?.data || [];
  const staffList = staffResponse?.data || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold mb-2">Записи клиентов</h1>
          <p className="text-muted-foreground">
            {bookingsResponse?.meta?.total_count 
              ? `Всего записей: ${bookingsResponse.meta.total_count}`
              : "Управление записями и расписанием"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant={viewMode === "table" ? "default" : "outline"}
            size="icon"
            onClick={() => setViewMode("table")}
            data-testid="button-view-table"
          >
            <Table className="h-4 w-4" />
          </Button>
          <Button
            variant={viewMode === "grid" ? "default" : "outline"}
            size="icon"
            onClick={() => setViewMode("grid")}
            data-testid="button-view-grid"
          >
            <LayoutGrid className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <BookingFiltersComponent
        filters={filters}
        onFiltersChange={setFilters}
        staffList={staffList.map(s => ({ id: s.id, name: s.name }))}
      />

      <div>
        {bookingsLoading ? (
          viewMode === "table" ? <TableLoadingSkeleton /> : <CardsLoadingSkeleton />
        ) : bookings.length > 0 ? (
          viewMode === "table" ? (
            <BookingsTable
              bookings={bookings}
              onViewDetails={setSelectedBooking}
            />
          ) : (
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
              {bookings.map((booking) => (
                <BookingCard
                  key={booking.id}
                  booking={booking}
                  onViewDetails={setSelectedBooking}
                />
              ))}
            </div>
          )
        ) : (
          <EmptyState
            icon={CalendarX}
            title="Записи не найдены"
            description="Попробуйте изменить параметры фильтрации или создайте новую запись"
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
