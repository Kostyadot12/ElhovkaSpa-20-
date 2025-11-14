import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { StatCard } from "@/components/stat-card";
import { StatsLoadingSkeleton, TableLoadingSkeleton } from "@/components/loading-skeleton";
import { EmptyState } from "@/components/empty-state";
import { DateRangeSelector } from "@/components/date-range-selector";
import { Sale } from "@shared/schema";
import { ShoppingBag, TrendingUp, Banknote, Download, AlertCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { DateRange, DatePreset, DATE_PRESETS, formatDateForAPI } from "@/lib/date-utils";
import { useSalesLoader } from "@/hooks/use-sales-loader";
import { LoadProgressCard } from "@/components/load-progress-card";

export default function ProductsSales() {
  const lastMonthPreset = DATE_PRESETS.find(p => p.value === "last-month");
  const [dateRange, setDateRange] = useState<DateRange>(lastMonthPreset?.getRange() || { from: new Date(), to: new Date() });
  const [selectedPreset, setSelectedPreset] = useState<DatePreset>("last-month");
  const [selectedMasterId, setSelectedMasterId] = useState<string>("all");
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>("all");

  const startDateFormatted = formatDateForAPI(dateRange.from);
  const endDateFormatted = formatDateForAPI(dateRange.to);

  // Используем хук для загрузки данных с API
  const { loadFromApi, isLoading: isLoadingFromApi, loadProgress } = useSalesLoader({
    startDate: startDateFormatted,
    endDate: endDateFormatted,
    companyId: selectedCompanyId,
    invalidateKeys: ['/api/sales'],
  });

  // Загрузить список сотрудников
  const { data: staffResponse, isLoading: isLoadingStaff } = useQuery<{
    success: boolean;
    data: Array<{ id: number; name: string; specialization?: string }>;
  }>({
    queryKey: ['/api/staff'],
    retry: 2,
    staleTime: 1000 * 60 * 5, // 5 minutes
  });

  const staff = staffResponse?.data || [];
  const staffMap = new Map(staff.map(s => [s.id, s.name]));

  // Загрузить список филиалов (компаний)
  const { data: companiesResponse, isLoading: isLoadingCompanies } = useQuery<{
    success: boolean;
    data: Array<{ id: number; title: string; publicTitle?: string; shortTitle?: string; city: string }>;
  }>({
    queryKey: ['/api/companies'],
    staleTime: 1000 * 60 * 10, // 10 minutes
  });

  const companies = companiesResponse?.data || [];
  const companyMap = new Map(companies.map(c => [c.id, c.shortTitle || c.publicTitle || c.title]));

  const { data: salesResponse, isLoading } = useQuery<{
    success: boolean;
    data: Sale[];
    meta?: { total_count?: number };
  }>({
    queryKey: [`/api/sales`, startDateFormatted, endDateFormatted, selectedMasterId, selectedCompanyId],
    queryFn: async () => {
      let url = `/api/sales?start_date=${startDateFormatted}&end_date=${endDateFormatted}`;
      if (selectedMasterId !== "all") {
        url += `&master_id=${selectedMasterId}`;
      }
      if (selectedCompanyId !== "all") {
        url += `&company_id=${selectedCompanyId}`;
      }
      const response = await fetch(url);
      if (!response.ok) throw new Error('Failed to fetch sales');
      return response.json();
    },
  });

  const sales = salesResponse?.data || [];

  const handleDateRangeChange = (range: DateRange, preset?: DatePreset) => {
    setDateRange(range);
    setSelectedPreset(preset || "custom");
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat('ru-RU', {
      style: 'currency',
      currency: 'RUB',
      minimumFractionDigits: 0,
      maximumFractionDigits: 0,
    }).format(amount);
  };

  const formatDate = (timestamp: number) => {
    return format(new Date(timestamp * 1000), 'd MMMM yyyy, HH:mm', { locale: ru });
  };

  // Статистика
  const totalSales = sales.length;
  const totalRevenue = sales.reduce((sum, s) => sum + (s.cost || 0) * Math.abs(s.amount || 1), 0);
  const avgSaleValue = totalSales > 0 ? totalRevenue / totalSales : 0;
  const subscriptionSales = sales.filter(s => s.isSubscription);
  const productSales = sales.filter(s => !s.isSubscription && !s.isCertificate);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold mb-2">Продажи товаров и абонементов</h1>
        <p className="text-muted-foreground">
          Статистика фактических покупок товаров и абонементов
        </p>
      </div>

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
        <Select 
          value={selectedMasterId} 
          onValueChange={setSelectedMasterId}
        >
          <SelectTrigger className="w-64" data-testid="select-administrator">
            <SelectValue placeholder="Все администраторы" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Все администраторы</SelectItem>
            {staff.map((member) => (
              <SelectItem key={member.id} value={member.id.toString()}>
                {member.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button
          onClick={() => loadFromApi()}
          disabled={isLoadingFromApi}
          data-testid="button-load-sales"
        >
          <Download className="mr-2 h-4 w-4" />
          {isLoadingFromApi ? 'Загрузка...' : 'Загрузить с API'}
        </Button>
        <Badge variant="secondary" data-testid="badge-sales-count">
          Продаж: {totalSales}
        </Badge>
      </div>

      {loadProgress && (
        <LoadProgressCard 
          progress={loadProgress}
          testId="progress-load-sales"
        />
      )}

      {isLoading ? (
        <>
          <StatsLoadingSkeleton />
          <TableLoadingSkeleton />
        </>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <StatCard
              icon={ShoppingBag}
              title="Всего продаж"
              value={totalSales}
              description="Количество операций"
              data-testid="stat-total-sales"
            />
            <StatCard
              icon={Banknote}
              title="Общая выручка"
              value={formatCurrency(totalRevenue)}
              description="Сумма всех продаж"
              data-testid="stat-total-revenue"
            />
            <StatCard
              icon={TrendingUp}
              title="Абонементов"
              value={subscriptionSales.length}
              description={`${Math.round(subscriptionSales.length / Math.max(totalSales, 1) * 100)}% от всех`}
              data-testid="stat-subscriptions"
            />
            <StatCard
              icon={TrendingUp}
              title="Средний чек"
              value={formatCurrency(avgSaleValue)}
              description="Средняя сумма продажи"
              data-testid="stat-average-check"
            />
          </div>

          {sales.length === 0 ? (
            <EmptyState
              title="Нет данных"
              description="За выбранный период не было продаж. Нажмите 'Загрузить с API' для загрузки данных."
              icon={ShoppingBag}
            />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>Список продаж</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Дата</TableHead>
                      <TableHead>Название товара</TableHead>
                      <TableHead>Администратор</TableHead>
                      <TableHead className="text-center">Кол-во</TableHead>
                      <TableHead className="text-right">Сумма</TableHead>
                      <TableHead className="text-center">Филиал</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sales.map((sale) => {
                      const administratorName = sale.masterId ? (staffMap.get(sale.masterId) || '—') : '—';
                      const companyName = sale.companyId ? (companyMap.get(sale.companyId) || '—') : '—';
                      return (
                        <TableRow key={sale.id} data-testid={`row-sale-${sale.id}`}>
                          <TableCell className="font-medium">
                            {formatDate(sale.date)}
                          </TableCell>
                          <TableCell>
                            {sale.goodTitle || 'Без названия'}
                          </TableCell>
                          <TableCell data-testid={`text-administrator-${sale.id}`}>
                            {administratorName}
                          </TableCell>
                          <TableCell className="text-center">
                            {Math.abs(sale.amount || 1)}
                          </TableCell>
                          <TableCell className="text-right font-semibold">
                            {formatCurrency((sale.cost || 0) * Math.abs(sale.amount || 1))}
                          </TableCell>
                          <TableCell className="text-center" data-testid={`text-company-${sale.id}`}>
                            {companyName}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
