import { useQuery } from "@tanstack/react-query";
import { StatCard } from "@/components/stat-card";
import { StatsLoadingSkeleton, TableLoadingSkeleton } from "@/components/loading-skeleton";
import { EmptyState } from "@/components/empty-state";
import { DateRangeSelector } from "@/components/date-range-selector";
import { GoodsTransaction } from "@shared/schema";
import { ShoppingCart, Package, TrendingUp, DollarSign, ArrowUpCircle, ArrowDownCircle } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { DateRange, DatePreset, DATE_PRESETS, formatDateForAPI } from "@/lib/date-utils";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type TransactionFilter = 'all' | 'usage';

export default function Sales() {
  const lastMonthPreset = DATE_PRESETS.find(p => p.value === "last-month");
  const [dateRange, setDateRange] = useState<DateRange>(lastMonthPreset?.getRange() || { from: new Date(), to: new Date() });
  const [selectedPreset, setSelectedPreset] = useState<DatePreset>("last-month");
  const [filter, setFilter] = useState<TransactionFilter>('all');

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

  // Все транзакции - это списания (usage)
  const usage = transactions.filter(t => t.amount && t.amount < 0);

  // Применяем фильтр
  const filteredTransactions = filter === 'usage' ? usage : transactions;

  // Статистика - сейчас у нас только списания абонементов
  const totalUsage = usage.length;
  const totalUsageValue = usage.reduce((sum, t) => sum + Math.abs(t.cost || 0), 0);
  
  // Уникальные абонементы (по loyalty_abonement_id)
  const uniqueAbonements = new Set(
    usage.filter(t => t.loyaltyAbonementId).map(t => t.loyaltyAbonementId)
  );
  const uniqueAbonementsCount = uniqueAbonements.size;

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
        <h1 className="text-3xl font-semibold mb-2">Использование абонементов</h1>
        <p className="text-muted-foreground">
          Статистика использования абонементов клиентами
        </p>
        <div className="mt-2 p-3 bg-muted/50 rounded-md text-sm text-muted-foreground">
          <strong>Важно:</strong> Данные о фактических продажах абонементов недоступны через YClients API. 
          Показаны только записи об использовании абонементов (списания визитов).
        </div>
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <DateRangeSelector
          value={dateRange}
          onChange={handleDateRangeChange}
          selectedPreset={selectedPreset}
        />
        <Select value={filter} onValueChange={(v) => setFilter(v as TransactionFilter)}>
          <SelectTrigger className="w-[240px]" data-testid="select-transaction-filter">
            <SelectValue placeholder="Фильтр" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Все абонементы</SelectItem>
            <SelectItem value="usage">Только использованные</SelectItem>
          </SelectContent>
        </Select>
        <Badge variant="secondary" data-testid="badge-transactions-count">
          Операций: {filteredTransactions.length}
        </Badge>
        <button
          className="px-4 py-2 bg-primary text-primary-foreground rounded hover:bg-primary/90"
          onClick={async () => {
            try {
              const url = `/api/test/sale?start_date=${startDateFormatted}&end_date=${endDateFormatted}`;
              console.log('[TEST] Calling:', url);
              const response = await fetch(url);
              const data = await response.json();
              console.log('[TEST] /sale endpoint response:', data);
              alert('Проверьте консоль браузера для результатов');
            } catch (error) {
              console.error('[TEST] Error:', error);
              alert('Ошибка: ' + error);
            }
          }}
        >
          TEST /sale API
        </button>
      </div>

      {isLoading ? (
        <>
          <StatsLoadingSkeleton />
          <TableLoadingSkeleton />
        </>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <StatCard
              icon={ArrowDownCircle}
              title="Всего списаний"
              value={totalUsage}
              description={`На сумму ${formatCurrency(totalUsageValue)}`}
              data-testid="stat-total-usage"
            />
            <StatCard
              icon={Package}
              title="Уникальных абонементов"
              value={uniqueAbonementsCount}
              description="Использовано разных абонементов"
              data-testid="stat-unique-abonements"
            />
            <StatCard
              icon={TrendingUp}
              title="Средняя стоимость визита"
              value={totalUsage > 0 ? formatCurrency(totalUsageValue / totalUsage) : formatCurrency(0)}
              description="Средняя стоимость одного визита"
              data-testid="stat-avg-cost"
            />
          </div>

          {filteredTransactions.length === 0 ? (
            <EmptyState
              title="Нет данных"
              description={`За выбранный период не было использования абонементов`}
              icon={ShoppingCart}
            />
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>Список использований</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Дата</TableHead>
                      <TableHead>Операция</TableHead>
                      <TableHead>Название абонемента</TableHead>
                      <TableHead className="text-center">Визитов</TableHead>
                      <TableHead className="text-right">Стоимость</TableHead>
                      <TableHead className="text-center">Тип</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredTransactions.map((transaction) => (
                      <TableRow key={transaction.id} data-testid={`row-transaction-${transaction.id}`}>
                        <TableCell className="font-medium">
                          {formatDate(transaction.date)}
                        </TableCell>
                        <TableCell>
                          <Badge variant="secondary" data-testid={`badge-operation-usage-${transaction.id}`}>
                            Списание
                          </Badge>
                        </TableCell>
                        <TableCell>
                          {transaction.title}
                        </TableCell>
                        <TableCell className="text-center">
                          {Math.abs(transaction.amount || 0)}
                        </TableCell>
                        <TableCell className="text-right font-semibold">
                          {formatCurrency(transaction.cost || 0)}
                        </TableCell>
                        <TableCell className="text-center">
                          {transaction.isSubscription ? (
                            <Badge variant="outline" data-testid={`badge-type-subscription-${transaction.id}`}>
                              Абонемент
                            </Badge>
                          ) : transaction.isCertificate ? (
                            <Badge variant="outline" data-testid={`badge-type-certificate-${transaction.id}`}>
                              Сертификат
                            </Badge>
                          ) : (
                            <Badge variant="outline" data-testid={`badge-type-other-${transaction.id}`}>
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
