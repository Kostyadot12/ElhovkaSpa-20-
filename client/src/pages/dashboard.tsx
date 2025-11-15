import { useQuery, useMutation } from "@tanstack/react-query";
import { StatCard } from "@/components/stat-card";
import { StatsLoadingSkeleton, TableLoadingSkeleton } from "@/components/loading-skeleton";
import { EmptyState } from "@/components/empty-state";
import { BookingsTable } from "@/components/bookings-table";
import { BookingDetailDialog } from "@/components/booking-detail-dialog";
import { DateRangeSelector } from "@/components/date-range-selector";
import { DashboardStats, BookingRecord, YClientsApiResponse, getBookingStatus } from "@shared/schema";
import { Calendar as CalendarIcon, CheckCircle2, Users, CalendarX, Download, RefreshCw, CreditCard, Ticket, Banknote, AlertCircle, UserX } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { DateRange, DatePreset, DATE_PRESETS, formatDateForAPI as formatDate, getDateRangeTimestamps } from "@/lib/date-utils";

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
  const yesterdayPreset = DATE_PRESETS.find(p => p.value === "yesterday");
  const [dateRange, setDateRange] = useState<DateRange>(yesterdayPreset?.getRange() || { from: new Date(), to: new Date() });
  const [selectedPreset, setSelectedPreset] = useState<DatePreset>("yesterday");
  const [selectedBooking, setSelectedBooking] = useState<BookingRecord | null>(null);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>("all");
  const { toast } = useToast();

  // Получить публичную конфигурацию (COMPANY_ID)
  const { data: configResponse } = useQuery<YClientsApiResponse<{ companyId: string | null }>>({
    queryKey: ['/api/config'],
  });
  const companyId = configResponse?.data?.companyId || undefined;

  // Загрузить список компаний (филиалов)
  const { data: companiesResponse } = useQuery<{
    success: boolean;
    data: Array<{ id: number; title: string; publicTitle?: string; shortTitle?: string; city: string }>;
  }>({
    queryKey: ['/api/companies'],
    staleTime: 1000 * 60 * 10, // 10 minutes
  });

  const companies = companiesResponse?.data || [];

  // Получить записи из кэша (БД) за выбранный диапазон дат
  const { startDate, endDate } = getDateRangeTimestamps(dateRange);
  
  const { data: bookingsResponse, isLoading: bookingsLoading } = useQuery<YClientsApiResponse<BookingRecord[]>>({
    queryKey: ['/api/bookings', startDate, endDate, selectedCompanyId],
    queryFn: async () => {
      // Формируем параметры запроса ВНУТРИ queryFn чтобы они обновлялись при изменении selectedCompanyId
      const queryParams = new URLSearchParams({
        start_date: startDate,
        end_date: endDate,
        count: '1000'
      });
      
      // Добавляем company_id если выбран конкретный филиал
      if (selectedCompanyId !== "all") {
        queryParams.append('company_id', selectedCompanyId);
      }
      
      const response = await fetch(`/api/bookings?${queryParams.toString()}`);
      if (!response.ok) {
        throw new Error('Failed to fetch bookings');
      }
      return response.json();
    },
  });

  const bookings = bookingsResponse?.data || [];

  // Состояние для прогресса загрузки
  const [loadProgress, setLoadProgress] = useState<{
    loaded: number;
    total: number;
    percentage: number;
    currentBranch?: string;
    branchIndex?: number;
    totalBranches?: number;
    overallLoaded?: number;
  } | null>(null);

  // Мутация для загрузки данных с API (с пагинацией и SSE для прогресса)
  const loadFromApiMutation = useMutation({
    mutationFn: async () => {
      const startDateFormatted = formatDate(dateRange.from);
      const endDateFormatted = formatDate(dateRange.to);
      
      return new Promise((resolve, reject) => {
        // Выбираем endpoint в зависимости от того, загружаем ли мы все филиалы
        const isAllBranches = selectedCompanyId === "all";
        const endpoint = isAllBranches 
          ? '/api/bookings/load-range-all-branches' 
          : '/api/bookings/load-range';
        
        // Создаем fetch запрос с SSE
        const requestBody: { start_date: string; end_date: string; company_id?: string } = {
          start_date: startDateFormatted,
          end_date: endDateFormatted,
        };
        
        // Добавляем company_id только для одного филиала
        if (!isAllBranches) {
          requestBody.company_id = selectedCompanyId;
        }
        
        fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(requestBody),
        })
          .then(response => {
            if (!response.ok) {
              throw new Error('Failed to start loading');
            }

            const reader = response.body?.getReader();
            const decoder = new TextDecoder();

            if (!reader) {
              reject(new Error('No response body'));
              return;
            }

            const processStream = async () => {
              let buffer = '';
              
              try {
                while (true) {
                  const { done, value } = await reader.read();
                  if (done) break;

                  // Декодируем chunk с опцией stream для корректной обработки многобайтовых символов
                  buffer += decoder.decode(value, { stream: true });
                  
                  // Обрабатываем только полные строки (заканчивающиеся на \n)
                  let newlineIndex;
                  while ((newlineIndex = buffer.indexOf('\n')) !== -1) {
                    const line = buffer.slice(0, newlineIndex).trim();
                    buffer = buffer.slice(newlineIndex + 1);

                    if (line.startsWith('data: ')) {
                      try {
                        const data = JSON.parse(line.slice(6));

                        if (data.type === 'progress') {
                          // Обновляем прогресс (поддерживаем оба формата: обычный и мульти-филиальный)
                          setLoadProgress({
                            loaded: data.loaded,
                            total: data.total,
                            percentage: data.percentage,
                            currentBranch: data.currentBranch,
                            branchIndex: data.branchIndex,
                            totalBranches: data.totalBranches,
                            overallLoaded: data.overallLoaded,
                          });
                        } else if (data.type === 'complete') {
                          // Загрузка завершена
                          setLoadProgress(null);
                          resolve(data);
                          return;
                        } else if (data.type === 'error') {
                          setLoadProgress(null);
                          reject(new Error(data.message));
                          return;
                        }
                      } catch (parseError) {
                        // Игнорируем ошибки парсинга отдельных строк
                        console.warn('Failed to parse SSE line:', line, parseError);
                      }
                    }
                  }
                }
                
                // Обрабатываем оставшиеся данные в буфере после завершения stream
                if (buffer.trim()) {
                  const line = buffer.trim();
                  if (line.startsWith('data: ')) {
                    try {
                      const data = JSON.parse(line.slice(6));
                      if (data.type === 'complete') {
                        setLoadProgress(null);
                        resolve(data);
                      }
                    } catch (parseError) {
                      console.warn('Failed to parse final SSE line:', line, parseError);
                    }
                  }
                }
              } catch (error) {
                setLoadProgress(null);
                reject(error);
              }
            };

            processStream();
          })
          .catch(reject);
      });
    },
    onSuccess: (data: any) => {
      const isMultiBranch = data.branchResults !== undefined;
      
      if (isMultiBranch) {
        const successCount = data.successfulBranches || 0;
        const totalCount = data.totalBranches || 0;
        const failedCount = totalCount - successCount;
        
        toast({
          title: "Данные загружены",
          description: failedCount > 0 
            ? `Загружено ${data.totalBookings} записей из ${successCount}/${totalCount} филиалов (${failedCount} с ошибками)`
            : `Загружено ${data.totalBookings} записей из ${totalCount} филиалов`,
        });
      } else {
        toast({
          title: "Данные загружены",
          description: `Загружено ${data.totalBookings} записей за ${data.pagesLoaded} запросов к API`,
        });
      }
      // Инвалидируем кэш чтобы обновить данные на экране
      queryClient.invalidateQueries({ 
        predicate: (query) => 
          typeof query.queryKey[0] === 'string' && 
          query.queryKey[0].startsWith('/api/bookings')
      });
    },
    onError: (error: any) => {
      setLoadProgress(null);
      toast({
        variant: "destructive",
        title: "Ошибка загрузки",
        description: error.message || "Не удалось загрузить данные с API",
      });
    },
  });

  const handleDateRangeChange = (range: DateRange, preset?: DatePreset) => {
    setDateRange(range);
    setSelectedPreset(preset || "custom");
  };

  // Вычислить статистику за выбранную дату из загруженных записей
  // Используем getBookingStatus() для правильного определения статусов
  const dateStats = {
    totalBookings: bookings.length,
    waitingBookings: bookings.filter(b => getBookingStatus(b) === 'waiting').length,
    attendedBookings: bookings.filter(b => getBookingStatus(b) === 'attended').length,
    noShowBookings: bookings.filter(b => getBookingStatus(b) === 'no-show').length,
    confirmedBookings: bookings.filter(b => getBookingStatus(b) === 'confirmed').length,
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

  // Статистика посещаемости (только для пришедших клиентов)
  const attendedBookings = bookings.filter(b => getBookingStatus(b) === 'attended');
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


  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold mb-2">Панель управления</h1>
        <p className="text-muted-foreground">
          Обзор записей и статистика
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3 flex-wrap">
          <DateRangeSelector
            value={dateRange}
            onChange={handleDateRangeChange}
            selectedPreset={selectedPreset}
          />
          <Select 
            value={selectedCompanyId} 
            onValueChange={setSelectedCompanyId}
          >
            <SelectTrigger className="w-64" data-testid="select-company">
              <SelectValue placeholder="Все филиалы" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Все филиалы</SelectItem>
              {companies.map((company) => (
                <SelectItem key={company.id} value={company.id.toString()}>
                  {company.shortTitle || company.publicTitle || company.title}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Badge variant="secondary" data-testid="badge-loaded-count">
            Записей: {bookings.length}
          </Badge>
        </div>
        <Button
          onClick={() => loadFromApiMutation.mutate()}
          disabled={loadFromApiMutation.isPending}
          data-testid="button-load-from-api"
        >
          {loadFromApiMutation.isPending ? (
            loadProgress ? (
              <>
                <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                {loadProgress.currentBranch ? (
                  <span className="flex flex-col items-start">
                    <span className="text-xs">{loadProgress.currentBranch} ({loadProgress.branchIndex}/{loadProgress.totalBranches})</span>
                    <span>{loadProgress.loaded}/{loadProgress.total} ({loadProgress.percentage}%)</span>
                  </span>
                ) : (
                  `Загружено ${loadProgress.loaded} из ${loadProgress.total} (${loadProgress.percentage}%)`
                )}
              </>
            ) : (
              <>
                <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
                Загрузка с API...
              </>
            )
          ) : (
            <>
              <Download className="mr-2 h-4 w-4" />
              Загрузить с API
            </>
          )}
        </Button>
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
                colorScheme="default"
                testId="stat-total-bookings"
              />
              <StatCard
                title="Ожидание"
                value={dateStats.waitingBookings}
                icon={CalendarIcon}
                colorScheme="warning"
                testId="stat-waiting-bookings"
              />
              <StatCard
                title="Пришел"
                value={dateStats.attendedBookings}
                icon={Users}
                colorScheme="success"
                testId="stat-attended-bookings"
              />
              <StatCard
                title="Не пришел"
                value={dateStats.noShowBookings}
                icon={UserX}
                colorScheme="danger"
                testId="stat-no-show-bookings"
              />
              <StatCard
                title="Подтвердил"
                value={dateStats.confirmedBookings}
                icon={CheckCircle2}
                colorScheme="info"
                testId="stat-confirmed-bookings"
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
            <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-4">
              <StatCard
                title="По абонементам (руб)"
                value={Math.round(dateStats.totalSubscriptionRevenue).toLocaleString('ru-RU')}
                icon={Ticket}
                testId="stat-subscription-revenue"
              />
              <StatCard
                title="Наличные/карта (руб)"
                value={Math.round(dateStats.totalCashRevenue).toLocaleString('ru-RU')}
                icon={CreditCard}
                testId="stat-cash-revenue"
              />
              <StatCard
                title="Общая выручка (руб)"
                value={Math.round(dateStats.totalRevenue).toLocaleString('ru-RU')}
                icon={Banknote}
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
        <h2 className="text-lg font-semibold mb-4">Записи</h2>
        {bookingsLoading ? (
          <TableLoadingSkeleton />
        ) : bookings && bookings.length > 0 ? (
          <BookingsTable
            bookings={bookings}
            onViewDetails={setSelectedBooking}
            companyId={companyId}
          />
        ) : (
          <EmptyState
            icon={CalendarX}
            title="Записи не найдены"
            description="За выбранный период записей не найдено в системе"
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

