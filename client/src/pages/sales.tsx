import { useQuery } from "@tanstack/react-query";
import { StatCard } from "@/components/stat-card";
import { StatsLoadingSkeleton, TableLoadingSkeleton } from "@/components/loading-skeleton";
import { EmptyState } from "@/components/empty-state";
import { DateRangeSelector } from "@/components/date-range-selector";
import { GoodsTransaction } from "@shared/schema";
import { ShoppingCart, Package, TrendingUp, DollarSign } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { DateRange, DatePreset, DATE_PRESETS, formatDateForAPI } from "@/lib/date-utils";

export default function Sales() {
  const yesterdayPreset = DATE_PRESETS.find(p => p.value === "yesterday");
  const [dateRange, setDateRange] = useState<DateRange>(yesterdayPreset?.getRange() || { from: new Date(), to: new Date() });
  const [selectedPreset, setSelectedPreset] = useState<DatePreset>("yesterday");

  const startDateFormatted = formatDateForAPI(dateRange.from);
  const endDateFormatted = formatDateForAPI(dateRange.to);

  const { data: transactionsResponse, isLoading } = useQuery<{
    success: boolean;
    data: GoodsTransaction[];
    meta?: { total_count?: number };
  }>({
    queryKey: [`/api/goods-transactions`, startDateFormatted, endDateFormatted],
    queryFn: async () => {
      const response = await fetch(`/api/goods-transactions?start_date=${startDateFormatted}&end_date=${endDateFormatted}`);
      if (!response.ok) throw new Error('Failed to fetch transactions');
      return response.json();
    },
  });

  const transactions = transactionsResponse?.data || [];

  // Фильтруем только продажи (amount > 0)
  const sales = transactions.filter(t => t.amount && t.amount > 0);

  // Статистика
  const totalSales = sales.length;
  const totalRevenue = sales.reduce((sum, t) => sum + (t.cost || 0), 0);
  const subscriptionSales = sales.filter(t => t.isSubscription).length;
  const subscriptionRevenue = sales.filter(t => t.isSubscription).reduce((sum, t) => sum + (t.cost || 0), 0);
  const otherSales = sales.filter(t => !t.isSubscription).length;
  const otherRevenue = sales.filter(t => !t.isSubscription).reduce((sum, t) => sum + (t.cost || 0), 0);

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

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold mb-2">Продажи товаров</h1>
        <p className="text-muted-foreground">
          Товарные операции и статистика продаж
        </p>
      </div>

      <div className="flex items-center gap-3">
        <DateRangeSelector
          value={dateRange}
          onChange={handleDateRangeChange}
          selectedPreset={selectedPreset}
        />
        <Badge variant="secondary" data-testid="badge-sales-count">
          Продаж: {totalSales}
        </Badge>
      </div>

      {isLoading ? (
        <>
          <StatsLoadingSkeleton />
          <TableLoadingSkeleton />
        </>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
            <StatCard
              icon={ShoppingCart}
              title="Всего продаж"
              value={totalSales}
              data-testid="stat-total-sales"
            />
            <StatCard
              icon={DollarSign}
              title="Общая выручка"
              value={formatCurrency(totalRevenue)}
              data-testid="stat-total-revenue"
            />
            <StatCard
              icon={Package}
              title="Абонементы"
              value={subscriptionSales}
              description={formatCurrency(subscriptionRevenue)}
              data-testid="stat-subscription-sales"
            />
            <StatCard
              icon={TrendingUp}
              title="Другие товары"
              value={otherSales}
              description={formatCurrency(otherRevenue)}
              data-testid="stat-other-sales"
            />
          </div>

          {sales.length === 0 ? (
            <EmptyState
              title="Нет продаж"
              description={`За выбранный период не было продаж товаров`}
              icon={ShoppingCart}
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
                      <TableHead>Название</TableHead>
                      <TableHead className="text-center">Количество</TableHead>
                      <TableHead className="text-right">Стоимость</TableHead>
                      <TableHead className="text-center">Тип</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sales.map((sale) => (
                      <TableRow key={sale.id} data-testid={`row-sale-${sale.id}`}>
                        <TableCell className="font-medium">
                          {formatDate(sale.date)}
                        </TableCell>
                        <TableCell>
                          {sale.title}
                        </TableCell>
                        <TableCell className="text-center">
                          {sale.amount}
                        </TableCell>
                        <TableCell className="text-right font-semibold">
                          {formatCurrency(sale.cost || 0)}
                        </TableCell>
                        <TableCell className="text-center">
                          {sale.isSubscription ? (
                            <Badge variant="default" data-testid={`badge-type-subscription-${sale.id}`}>
                              Абонемент
                            </Badge>
                          ) : sale.isCertificate ? (
                            <Badge variant="secondary" data-testid={`badge-type-certificate-${sale.id}`}>
                              Сертификат
                            </Badge>
                          ) : (
                            <Badge variant="outline" data-testid={`badge-type-other-${sale.id}`}>
                              Товар
                            </Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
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
