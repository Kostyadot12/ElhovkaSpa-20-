import { useQuery } from "@tanstack/react-query";
import { StatCard } from "@/components/stat-card";
import { StatsLoadingSkeleton } from "@/components/loading-skeleton";
import { EmptyState } from "@/components/empty-state";
import { Calendar as CalendarIcon, Users, TrendingUp, Banknote, ShoppingBag } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { format } from "date-fns";
import { ru } from "date-fns/locale";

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

// Helper: форматировать валюту
function formatCurrency(amount: number): string {
  return `${Math.round(amount).toLocaleString('ru-RU')} ₽`;
}

// Типы для API response
interface AdminSalesData {
  masterId: number;
  count: number;
  totalRevenue: number;
  averageCheck: number;
}

interface AdminSalesResponse {
  success: boolean;
  data: AdminSalesData[];
  meta: {
    total_admins: number;
    total_sales: number;
    date_range: {
      start_date: string;
      end_date: string;
    };
  };
}

interface Staff {
  id: number;
  name: string;
}

interface StaffResponse {
  success: boolean;
  data: Staff[];
}

export default function AdminAnalytics() {
  // По умолчанию - текущая неделя
  const now = new Date();
  const [startDate, setStartDate] = useState<Date>(getWeekStart(now));
  const [endDate, setEndDate] = useState<Date>(getWeekEnd(now));

  // Загрузить аналитику
  const startDateStr = formatDateForAPI(startDate);
  const endDateStr = formatDateForAPI(endDate);
  
  const { data: analyticsResponse, isLoading, error } = useQuery<AdminSalesResponse>({
    queryKey: [`/api/admin-analytics/sales?start_date=${startDateStr}&end_date=${endDateStr}`],
  });

  // Загрузить staff для получения имен
  const { data: staffResponse } = useQuery<StaffResponse>({
    queryKey: ['/api/staff'],
  });

  // Создаем Map для быстрого поиска имен по ID
  const staffMap = new Map<number, string>();
  if (staffResponse?.data) {
    for (const member of staffResponse.data) {
      staffMap.set(member.id, member.name);
    }
  }

  // Подготовка данных для отображения
  const adminList = analyticsResponse?.data || [];
  const totalAdmins = analyticsResponse?.meta.total_admins || 0;
  const totalSales = analyticsResponse?.meta.total_sales || 0;
  const totalRevenue = adminList.reduce((sum, admin) => sum + admin.totalRevenue, 0);
  const avgCheck = totalSales > 0 ? totalRevenue / totalSales : 0;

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
          Статистика продаж абонементов по администраторам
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
      {!isLoading && !error && analyticsResponse && (
        <>
          {/* Summary Stats */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              title="Администраторов"
              value={totalAdmins}
              description="С продажами абонементов"
              icon={Users}
              data-testid="stat-total-admins"
            />
            <StatCard
              title="Всего продаж"
              value={totalSales}
              description="Абонементов продано"
              icon={ShoppingBag}
              data-testid="stat-total-sales"
            />
            <StatCard
              title="Общая выручка"
              value={formatCurrency(totalRevenue)}
              description="От продажи абонементов"
              icon={Banknote}
              data-testid="stat-total-revenue"
            />
            <StatCard
              title="Средний чек"
              value={formatCurrency(avgCheck)}
              description="Средняя стоимость"
              icon={TrendingUp}
              data-testid="stat-average-check"
            />
          </div>

          {/* Administrators Table */}
          <Card>
            <CardHeader>
              <CardTitle>Рейтинг администраторов</CardTitle>
              <CardDescription>
                Статистика продаж абонементов по каждому администратору
              </CardDescription>
            </CardHeader>
            <CardContent>
              {adminList.length === 0 ? (
                <EmptyState 
                  icon={Users}
                  title="Нет данных"
                  description="За выбранный период нет записей о продаже абонементов. Загрузите данные на странице 'Продажи'."
                />
              ) : (
                <div className="overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="min-w-[200px]">Администратор</TableHead>
                        <TableHead className="text-right">Продано</TableHead>
                        <TableHead className="text-right">Выручка</TableHead>
                        <TableHead className="text-right">Средний чек</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {adminList.map((admin) => {
                        const adminName = staffMap.get(admin.masterId) || `ID ${admin.masterId}`;
                        return (
                          <TableRow key={admin.masterId} data-testid={`row-admin-${admin.masterId}`}>
                            <TableCell className="font-medium" data-testid={`text-admin-name-${admin.masterId}`}>
                              {adminName}
                            </TableCell>
                            <TableCell className="text-right" data-testid={`text-count-${admin.masterId}`}>
                              {admin.count}
                            </TableCell>
                            <TableCell className="text-right font-medium" data-testid={`text-revenue-${admin.masterId}`}>
                              {formatCurrency(admin.totalRevenue)}
                            </TableCell>
                            <TableCell className="text-right text-muted-foreground" data-testid={`text-avg-check-${admin.masterId}`}>
                              {formatCurrency(admin.averageCheck)}
                            </TableCell>
                          </TableRow>
                        );
                      })}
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
