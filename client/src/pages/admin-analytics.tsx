import { useQuery } from "@tanstack/react-query";
import { StatCard } from "@/components/stat-card";
import { StatsLoadingSkeleton } from "@/components/loading-skeleton";
import { EmptyState } from "@/components/empty-state";
import { Users, TrendingUp, Banknote, ShoppingBag, Download } from "lucide-react";
import { useState } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DateRangeSelector } from "@/components/date-range-selector";
import { DateRange, DatePreset, DATE_PRESETS, formatDateForAPI } from "@/lib/date-utils";
import { Button } from "@/components/ui/button";
import { useSalesLoader } from "@/hooks/use-sales-loader";
import { LoadProgressCard } from "@/components/load-progress-card";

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
  company_id?: number;
}

interface StaffResponse {
  success: boolean;
  data: Staff[];
}

interface Company {
  id: number;
  title: string;
  publicTitle?: string;
  shortTitle?: string;
}

interface CompaniesResponse {
  success: boolean;
  data: Company[];
}

export default function AdminAnalytics() {
  // По умолчанию - этот месяц
  const thisMonthPreset = DATE_PRESETS.find(p => p.value === "this-month");
  const [dateRange, setDateRange] = useState<DateRange>(thisMonthPreset?.getRange() || { from: new Date(), to: new Date() });
  const [selectedPreset, setSelectedPreset] = useState<DatePreset>("this-month");

  // Загрузить аналитику
  const startDateStr = formatDateForAPI(dateRange.from);
  const endDateStr = formatDateForAPI(dateRange.to);
  
  const { data: analyticsResponse, isLoading, error } = useQuery<AdminSalesResponse>({
    queryKey: ['/api/admin-analytics/sales', startDateStr, endDateStr],
    queryFn: async () => {
      const response = await fetch(`/api/admin-analytics/sales?start_date=${startDateStr}&end_date=${endDateStr}`);
      if (!response.ok) throw new Error('Failed to fetch admin analytics');
      return response.json();
    },
  });

  // Загрузить staff для получения имен и филиалов
  const { data: staffResponse } = useQuery<StaffResponse>({
    queryKey: ['/api/staff'],
  });

  // Загрузить список компаний (филиалов)
  const { data: companiesResponse } = useQuery<CompaniesResponse>({
    queryKey: ['/api/companies'],
  });

  // Создаем Map для быстрого поиска имен по ID
  const staffMap = new Map<number, string>();
  const staffCompanyMap = new Map<number, number>();
  if (staffResponse?.data) {
    for (const member of staffResponse.data) {
      staffMap.set(member.id, member.name);
      if (member.company_id) {
        staffCompanyMap.set(member.id, member.company_id);
      }
    }
  }

  // Создаем Map для быстрого поиска названий филиалов
  const companyMap = new Map<number, string>();
  if (companiesResponse?.data) {
    for (const company of companiesResponse.data) {
      companyMap.set(company.id, company.shortTitle || company.publicTitle || company.title);
    }
  }

  // Подготовка данных для отображения
  const adminList = analyticsResponse?.data || [];
  const totalAdmins = analyticsResponse?.meta.total_admins || 0;
  const totalSales = analyticsResponse?.meta.total_sales || 0;
  const totalRevenue = adminList.reduce((sum, admin) => sum + admin.totalRevenue, 0);
  const avgCheck = totalSales > 0 ? totalRevenue / totalSales : 0;

  // Handler для изменения диапазона дат
  const handleDateRangeChange = (range: DateRange, preset?: DatePreset) => {
    setDateRange(range);
    setSelectedPreset(preset || "custom");
  };

  // Используем хук для загрузки данных с API
  const { loadFromApi, isLoading: isLoadingFromApi, loadProgress } = useSalesLoader({
    startDate: startDateStr,
    endDate: endDateStr,
    invalidateKeys: ['/api/admin-analytics/sales', '/api/sales'],
  });

  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div className="space-y-2">
        <h1 className="text-3xl font-bold" data-testid="text-page-title">Администраторы</h1>
        <p className="text-muted-foreground">
          Статистика продаж абонементов по администраторам
        </p>
      </div>

      {/* Date Range Selector and Load Button */}
      <div className="flex items-center gap-3 flex-wrap">
        <DateRangeSelector
          value={dateRange}
          onChange={handleDateRangeChange}
          selectedPreset={selectedPreset}
        />
        <Button
          onClick={() => loadFromApi()}
          disabled={isLoadingFromApi}
          data-testid="button-load-admin-sales"
        >
          <Download className="mr-2 h-4 w-4" />
          {isLoadingFromApi ? 'Загрузка...' : 'Загрузить с API'}
        </Button>
      </div>

      {/* Loading Progress */}
      {loadProgress && (
        <LoadProgressCard 
          progress={loadProgress}
          testId="progress-load-admin-sales"
        />
      )}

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
                        <TableHead className="min-w-[150px]">Филиал</TableHead>
                        <TableHead className="text-right">Продано</TableHead>
                        <TableHead className="text-right">Выручка</TableHead>
                        <TableHead className="text-right">Средний чек</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {adminList.map((admin) => {
                        const adminName = staffMap.get(admin.masterId) || `ID ${admin.masterId}`;
                        const companyId = staffCompanyMap.get(admin.masterId);
                        const companyName = companyId ? (companyMap.get(companyId) || '—') : '—';
                        return (
                          <TableRow key={admin.masterId} data-testid={`row-admin-${admin.masterId}`}>
                            <TableCell className="font-medium" data-testid={`text-admin-name-${admin.masterId}`}>
                              {adminName}
                            </TableCell>
                            <TableCell className="text-muted-foreground" data-testid={`text-company-${admin.masterId}`}>
                              {companyName}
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
