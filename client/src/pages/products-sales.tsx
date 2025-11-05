import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { StatCard } from "@/components/stat-card";
import { StatsLoadingSkeleton, TableLoadingSkeleton } from "@/components/loading-skeleton";
import { EmptyState } from "@/components/empty-state";
import { DateRangeSelector } from "@/components/date-range-selector";
import { GoodsTransaction } from "@shared/schema";
import { ShoppingBag, TrendingUp, DollarSign, AlertCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { DateRange, DatePreset, DATE_PRESETS, formatDateForAPI } from "@/lib/date-utils";
export default function ProductsSales() {
  const lastMonthPreset = DATE_PRESETS.find(p => p.value === "last-month");
  const [dateRange, setDateRange] = useState<DateRange>(lastMonthPreset?.getRange() || { from: new Date(), to: new Date() });
  const [selectedPreset, setSelectedPreset] = useState<DatePreset>("last-month");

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
      if (!response.ok) throw new Error('Failed to fetch goods transactions');
      return response.json();
    },
  });

  const transactions = transactionsResponse?.data || [];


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
  const totalTransactions = transactions.length;
  const totalRevenue = transactions.reduce((sum, t) => sum + Math.abs((t.cost || 0) * (t.amount || 1)), 0);
  const avgTransactionValue = totalTransactions > 0 ? totalRevenue / totalTransactions : 0;
  const subscriptionTransactions = transactions.filter(t => t.isSubscription);
  const productTransactions = transactions.filter(t => !t.isSubscription && !t.isCertificate);

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold mb-2">Транзакции товаров и абонементов</h1>
        <p className="text-muted-foreground">
          Статистика использования товаров и абонементов из визитов
        </p>
        <Card className="mt-4 bg-orange-50 dark:bg-orange-950/20 border-orange-200 dark:border-orange-800">
          <CardContent className="pt-4">
            <div className="flex gap-3">
              <AlertCircle className="h-5 w-5 text-orange-600 dark:text-orange-400 flex-shrink-0 mt-0.5" />
              <div className="space-y-2 text-sm">
                <p className="font-semibold text-orange-900 dark:text-orange-100">
                  Ограничение YClients API
                </p>
                <p className="text-orange-800 dark:text-orange-200">
                  YClients API не предоставляет отдельный endpoint для продаж товаров. Данные на этой странице показывают 
                  <strong> использование товаров и абонементов</strong> (поле goods_transactions), извлеченные из записей визитов.
                </p>
                <p className="text-orange-700 dark:text-orange-300 text-xs">
                  <strong>Проверенные endpoint'ы:</strong> /sale (404), /storage_sale (404), /transactions (финансовые операции с другой структурой).
                  Система отображает транзакции из поля goods_transactions визитов.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <DateRangeSelector
          value={dateRange}
          onChange={handleDateRangeChange}
          selectedPreset={selectedPreset}
        />
        <Badge variant="secondary" data-testid="badge-transactions-count">
          Транзакций: {totalTransactions}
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
              icon={ShoppingBag}
              title="Всего транзакций"
              value={totalTransactions}
              description="Количество операций"
              data-testid="stat-total-transactions"
            />
            <StatCard
              icon={DollarSign}
              title="Общая сумма"
              value={formatCurrency(totalRevenue)}
              description="Сумма всех транзакций"
              data-testid="stat-total-revenue"
            />
            <StatCard
              icon={TrendingUp}
              title="Абонементов"
              value={subscriptionTransactions.length}
              description={`${Math.round(subscriptionTransactions.length / Math.max(totalTransactions, 1) * 100)}% от всех`}
              data-testid="stat-subscriptions"
            />
            <StatCard
              icon={ShoppingBag}
              title="Товаров"
              value={productTransactions.length}
              description={`${Math.round(productTransactions.length / Math.max(totalTransactions, 1) * 100)}% от всех`}
              data-testid="stat-products"
            />
          </div>

          {transactions.length === 0 ? (
            <EmptyState
              title="Нет данных"
              description="За выбранный период не было транзакций товаров. Загрузите визиты на странице Записей."
              icon={ShoppingBag}
            />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>Список транзакций товаров</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Дата визита</TableHead>
                      <TableHead>Название</TableHead>
                      <TableHead className="text-center">Кол-во</TableHead>
                      <TableHead className="text-right">Стоимость</TableHead>
                      <TableHead className="text-center">Тип</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {transactions.map((transaction) => (
                      <TableRow key={transaction.id} data-testid={`row-transaction-${transaction.id}`}>
                        <TableCell className="font-medium">
                          {formatDate(transaction.date)}
                        </TableCell>
                        <TableCell>
                          {transaction.title || 'Без названия'}
                        </TableCell>
                        <TableCell className="text-center">
                          {Math.abs(transaction.amount || 1)}
                        </TableCell>
                        <TableCell className="text-right font-semibold">
                          {formatCurrency(Math.abs((transaction.cost || 0) * (transaction.amount || 1)))}
                        </TableCell>
                        <TableCell className="text-center">
                          {transaction.isSubscription ? (
                            <Badge variant="default" data-testid={`badge-type-subscription-${transaction.id}`}>
                              Абонемент
                            </Badge>
                          ) : transaction.isCertificate ? (
                            <Badge variant="secondary" data-testid={`badge-type-certificate-${transaction.id}`}>
                              Сертификат
                            </Badge>
                          ) : (
                            <Badge variant="outline" data-testid={`badge-type-product-${transaction.id}`}>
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
