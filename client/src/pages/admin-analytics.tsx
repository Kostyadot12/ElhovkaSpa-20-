import { useQuery, useMutation } from "@tanstack/react-query";
import { StatCard } from "@/components/stat-card";
import { StatsLoadingSkeleton } from "@/components/loading-skeleton";
import { EmptyState } from "@/components/empty-state";
import { AdminAnalyticsResponse } from "@shared/schema";
import { Calendar as CalendarIcon, Users, TrendingUp, DollarSign, Percent, Download, RefreshCw } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

// Helper: форматировать дату для API (YYYY-MM-DD)
function formatDateForAPI(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Helper: получить начало недели (понедельник)
function getWeekStart(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? -6 : 1 - day; // Понедельник
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

// Helper: получить конец недели (воскресенье)
function getWeekEnd(date: Date): Date {
  const d = new Date(date);
  const day = d.getDay();
  const diff = day === 0 ? 0 : 7 - day; // Воскресенье
  d.setDate(d.getDate() + diff);
  d.setHours(23, 59, 59, 999);
  return d;
}

export default function AdminAnalytics() {
  // По умолчанию - текущая неделя
  const now = new Date();
  const [startDate, setStartDate] = useState<Date>(getWeekStart(now));
  const [endDate, setEndDate] = useState<Date>(getWeekEnd(now));
  const { toast } = useToast();

  // Загрузить аналитику
  const startDateStr = formatDateForAPI(startDate);
  const endDateStr = formatDateForAPI(endDate);
  
  const { data: analytics, isLoading, error } = useQuery<AdminAnalyticsResponse>({
    queryKey: [`/api/admin-analytics?start_date=${startDateStr}&end_date=${endDateStr}`],
  });

  // Состояние для прогресса загрузки
  const [loadProgress, setLoadProgress] = useState<{
    loaded: number;
    total: number;
    percentage: number;
  } | null>(null);

  // Мутация для загрузки данных с API (с пагинацией и SSE для прогресса)
  const loadFromApiMutation = useMutation({
    mutationFn: async () => {
      return new Promise((resolve, reject) => {
        // Создаем fetch запрос с SSE
        fetch('/api/bookings/load-range', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            start_date: startDateStr,
            end_date: endDateStr,
          }),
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
                          // Обновляем прогресс
                          setLoadProgress({
                            loaded: data.loaded,
                            total: data.total,
                            percentage: data.percentage,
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
      toast({
        title: "Данные загружены",
        description: `Загружено ${data.totalBookings} записей за ${data.pagesLoaded} запросов к API`,
      });
      // Инвалидируем кэш для обновления данных
      queryClient.invalidateQueries({ 
        predicate: (query) => 
          typeof query.queryKey[0] === 'string' && 
          (query.queryKey[0].startsWith('/api/bookings') || query.queryKey[0].startsWith('/api/admin-analytics'))
      });
    },
    onError: (error: Error) => {
      toast({
        variant: "destructive",
        title: "Ошибка загрузки",
        description: error.message || "Не удалось загрузить данные с API",
      });
    },
  });

  // Preset кнопки для быстрого выбора периода
  const handleThisWeek = () => {
    setStartDate(getWeekStart(now));
    setEndDate(getWeekEnd(now));
  };

  const handleLastWeek = () => {
    const lastWeek = new Date(now);
    lastWeek.setDate(now.getDate() - 7);
    setStartDate(getWeekStart(lastWeek));
    setEndDate(getWeekEnd(lastWeek));
  };

  const handleThisMonth = () => {
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);
    setStartDate(monthStart);
    setEndDate(monthEnd);
  };

  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div className="space-y-2">
        <h1 className="text-3xl font-bold" data-testid="text-page-title">Администраторы</h1>
        <p className="text-muted-foreground">
          Эффективность продажи абонементов walk-in клиентам
        </p>
      </div>

      {/* Date Range Selector */}
      <div className="flex flex-wrap gap-2 items-center">
        <div className="flex gap-2 items-center">
          <span className="text-sm text-muted-foreground">Период:</span>
          
          {/* Start Date */}
          <Popover>
            <PopoverTrigger asChild>
              <Button 
                variant="outline" 
                size="default"
                data-testid="button-select-start-date"
              >
                <CalendarIcon className="mr-2 h-4 w-4" />
                {format(startDate, "d MMM yyyy", { locale: ru })}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <Calendar
                mode="single"
                selected={startDate}
                onSelect={(date) => date && setStartDate(date)}
                locale={ru}
                disabled={(date) => date > endDate}
                data-testid="calendar-start-date"
              />
            </PopoverContent>
          </Popover>

          <span className="text-sm text-muted-foreground">—</span>

          {/* End Date */}
          <Popover>
            <PopoverTrigger asChild>
              <Button 
                variant="outline" 
                size="default"
                data-testid="button-select-end-date"
              >
                <CalendarIcon className="mr-2 h-4 w-4" />
                {format(endDate, "d MMM yyyy", { locale: ru })}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <Calendar
                mode="single"
                selected={endDate}
                onSelect={(date) => date && setEndDate(date)}
                locale={ru}
                disabled={(date) => date < startDate}
                data-testid="calendar-end-date"
              />
            </PopoverContent>
          </Popover>
        </div>

        {/* Quick Select Buttons */}
        <div className="flex gap-2">
          <Button 
            variant="outline" 
            size="sm" 
            onClick={handleThisWeek}
            data-testid="button-this-week"
          >
            Эта неделя
          </Button>
          <Button 
            variant="outline" 
            size="sm" 
            onClick={handleLastWeek}
            data-testid="button-last-week"
          >
            Прошлая неделя
          </Button>
          <Button 
            variant="outline" 
            size="sm" 
            onClick={handleThisMonth}
            data-testid="button-this-month"
          >
            Этот месяц
          </Button>
        </div>

        {/* Load from API Button */}
        <Button
          variant="default"
          size="sm"
          onClick={() => loadFromApiMutation.mutate()}
          disabled={loadFromApiMutation.isPending}
          data-testid="button-load-from-api"
        >
          {loadFromApiMutation.isPending ? (
            <>
              <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
              {loadProgress 
                ? `Загружено ${loadProgress.loaded} из ${loadProgress.total} (${loadProgress.percentage}%)`
                : "Загрузка..."
              }
            </>
          ) : (
            <>
              <Download className="mr-2 h-4 w-4" />
              Загрузить с API
            </>
          )}
        </Button>
      </div>

      {/* Loading State */}
      {isLoading && <StatsLoadingSkeleton />}

      {/* Error State */}
      {error && (
        <EmptyState 
          icon={Users}
          title="Не удалось загрузить данные"
          description="Попробуйте обновить страницу или выбрать другой период"
        />
      )}

      {/* Content */}
      {!isLoading && !error && analytics && (
        <>
          {/* Summary Stats */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            <StatCard
              title="Потенциал"
              value={analytics.summary.totalPotential}
              description="Клиентов без абонемента"
              icon={Users}
              data-testid="stat-total-potential"
            />
            <StatCard
              title="Продано"
              value={analytics.summary.totalSold}
              description="Абонементов"
              icon={TrendingUp}
              data-testid="stat-total-sold"
            />
            <StatCard
              title="Конверсия"
              value={`${analytics.summary.conversionRate}%`}
              description="Процент продаж"
              icon={Percent}
              data-testid="stat-conversion-rate"
            />
            <StatCard
              title="Выручка"
              value={`${analytics.summary.totalRevenue.toLocaleString('ru-RU')} ₽`}
              description="От продажи абонементов"
              icon={DollarSign}
              data-testid="stat-total-revenue"
            />
            <StatCard
              title="Средний чек"
              value={`${analytics.summary.averageTicket.toLocaleString('ru-RU')} ₽`}
              description="Стоимость абонемента"
              icon={DollarSign}
              data-testid="stat-average-ticket"
            />
          </div>

          {/* Administrators Table */}
          <Card>
            <CardHeader>
              <CardTitle>Рейтинг администраторов</CardTitle>
              <CardDescription>
                Статистика по каждому администратору за выбранный период
              </CardDescription>
            </CardHeader>
            <CardContent>
              {analytics.adminStats.length === 0 ? (
                <EmptyState 
                  icon={Users}
                  title="Нет данных"
                  description="За выбранный период нет записей о продаже абонементов"
                />
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="min-w-[200px]">Администратор</TableHead>
                        <TableHead className="text-right">Потенциал</TableHead>
                        <TableHead className="text-right">Продано</TableHead>
                        <TableHead className="text-right">Конверсия</TableHead>
                        <TableHead className="text-right">Выручка</TableHead>
                        <TableHead className="text-right">Средний чек</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {analytics.adminStats.map((admin) => (
                        <TableRow key={admin.staffId} data-testid={`row-admin-${admin.staffId}`}>
                          <TableCell className="font-medium" data-testid={`text-admin-name-${admin.staffId}`}>
                            {admin.staffName}
                          </TableCell>
                          <TableCell className="text-right" data-testid={`text-potential-${admin.staffId}`}>
                            {admin.potential}
                          </TableCell>
                          <TableCell className="text-right" data-testid={`text-sold-${admin.staffId}`}>
                            {admin.sold}
                          </TableCell>
                          <TableCell className="text-right" data-testid={`text-conversion-${admin.staffId}`}>
                            <Badge 
                              variant={admin.conversionRate >= 50 ? "default" : admin.conversionRate >= 25 ? "secondary" : "outline"}
                              data-testid={`badge-conversion-${admin.staffId}`}
                            >
                              {admin.conversionRate}%
                            </Badge>
                          </TableCell>
                          <TableCell className="text-right font-medium" data-testid={`text-revenue-${admin.staffId}`}>
                            {admin.revenue.toLocaleString('ru-RU')} ₽
                          </TableCell>
                          <TableCell className="text-right text-muted-foreground" data-testid={`text-avg-ticket-${admin.staffId}`}>
                            {admin.averageTicket > 0 
                              ? `${admin.averageTicket.toLocaleString('ru-RU')} ₽`
                              : '—'}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
