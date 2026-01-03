import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { 
  BarChart3, 
  MessageSquare, 
  CheckCircle2, 
  XCircle, 
  Clock, 
  Send, 
  ArrowRightLeft, 
  Ban, 
  Users,
  Percent,
  TrendingUp,
  Mail,
  MailOpen
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DateRangeSelector } from "@/components/date-range-selector";
import { DateRange, DatePreset, DATE_PRESETS, getDateRangeTimestamps } from "@/lib/date-utils";
import { Skeleton } from "@/components/ui/skeleton";
import { Progress } from "@/components/ui/progress";

interface CompanyData {
  id: number;
  title: string;
  publicTitle?: string;
  shortTitle?: string;
  city: string;
}

interface AnalyticsData {
  period: {
    startDate: string;
    endDate: string;
  };
  bookings: {
    total: number;
    withSmsSent: number;
    withoutSms: number;
  };
  statuses: {
    waiting: number;
    confirmed: number;
    attended: number;
    noShow: number;
  };
  smsStats: {
    totalSent: number;
    responses: {
      confirm: number;
      transfer: number;
      cancel: number;
      total: number;
    };
    noResponse: number;
  };
  rates: {
    responseRate: number;
    confirmRate: number;
  };
}

function StatCard({ 
  title, 
  value, 
  subtitle, 
  icon: Icon, 
  className,
  valueClassName
}: { 
  title: string; 
  value: number | string; 
  subtitle?: string; 
  icon: typeof BarChart3;
  className?: string;
  valueClassName?: string;
}) {
  return (
    <Card className={className}>
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
        <Icon className="h-4 w-4 text-muted-foreground" />
      </CardHeader>
      <CardContent>
        <div className={`text-2xl font-bold ${valueClassName || ''}`}>{value}</div>
        {subtitle && <p className="text-xs text-muted-foreground mt-1">{subtitle}</p>}
      </CardContent>
    </Card>
  );
}

function StatCardSkeleton() {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-4 w-4" />
      </CardHeader>
      <CardContent>
        <Skeleton className="h-8 w-16" />
        <Skeleton className="h-3 w-32 mt-2" />
      </CardContent>
    </Card>
  );
}

export default function Analytics() {
  const weekPreset = DATE_PRESETS.find(p => p.value === "this-week");
  const [dateRange, setDateRange] = useState<DateRange>(weekPreset?.getRange() || { from: new Date(), to: new Date() });
  const [selectedPreset, setSelectedPreset] = useState<DatePreset>("this-week");
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>("all");

  const { startDate, endDate } = getDateRangeTimestamps(dateRange);

  const { data: companiesResponse } = useQuery<{
    success: boolean;
    data: Array<CompanyData>;
  }>({
    queryKey: ['/api/companies'],
    staleTime: 1000 * 60 * 10,
  });

  const companies = companiesResponse?.data || [];

  const { data: analyticsResponse, isLoading } = useQuery<{
    success: boolean;
    data: AnalyticsData;
  }>({
    queryKey: ['/api/analytics/sms-confirmation', startDate, endDate, selectedCompanyId],
    queryFn: async () => {
      const startTs = parseInt(startDate, 10);
      const endTs = parseInt(endDate, 10);
      const params = new URLSearchParams({
        startDate: new Date(startTs * 1000).toISOString(),
        endDate: new Date(endTs * 1000).toISOString(),
      });
      if (selectedCompanyId !== 'all') {
        params.append('companyId', selectedCompanyId);
      }
      const response = await fetch(`/api/analytics/sms-confirmation?${params}`);
      return response.json();
    },
    staleTime: 1000 * 60 * 5,
  });

  const data = analyticsResponse?.data;

  const handleDateRangeChange = (range: DateRange, preset?: DatePreset) => {
    setDateRange(range);
    if (preset) {
      setSelectedPreset(preset);
    }
  };

  const formatDateRange = () => {
    if (!dateRange.from) return "";
    const fromStr = format(dateRange.from, "d MMM", { locale: ru });
    const toStr = dateRange.to ? format(dateRange.to, "d MMM yyyy", { locale: ru }) : "";
    return `${fromStr} — ${toStr}`;
  };

  return (
    <div className="flex flex-col h-full" data-testid="analytics-page">
      <header className="border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 sticky top-0 z-10">
        <div className="flex items-center justify-between gap-4 p-4">
          <div className="flex items-center gap-3">
            <BarChart3 className="h-6 w-6 text-primary" />
            <div>
              <h1 className="text-xl font-semibold">Аналитика SMS-подтверждений</h1>
              <p className="text-sm text-muted-foreground">{formatDateRange()}</p>
            </div>
          </div>
          
          <div className="flex items-center gap-3">
            <Select value={selectedCompanyId} onValueChange={setSelectedCompanyId}>
              <SelectTrigger className="w-[180px]" data-testid="select-company">
                <SelectValue placeholder="Филиал" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Все филиалы</SelectItem>
                {companies.map((company) => (
                  <SelectItem key={company.id} value={String(company.id)}>
                    {company.shortTitle || company.publicTitle || company.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            
            <DateRangeSelector
              value={dateRange}
              selectedPreset={selectedPreset}
              onChange={handleDateRangeChange}
            />
          </div>
        </div>
      </header>

      <div className="flex-1 overflow-auto p-4 space-y-6">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {isLoading ? (
            <>
              <StatCardSkeleton />
              <StatCardSkeleton />
              <StatCardSkeleton />
              <StatCardSkeleton />
            </>
          ) : data ? (
            <>
              <StatCard
                title="Всего записей"
                value={data.bookings.total}
                subtitle={`Получили SMS: ${data.bookings.withSmsSent}`}
                icon={Users}
              />
              <StatCard
                title="Отправлено SMS"
                value={data.smsStats.totalSent}
                subtitle={`${data.bookings.withSmsSent} клиентов`}
                icon={Send}
              />
              <StatCard
                title="Получено ответов"
                value={data.smsStats.responses.total}
                subtitle={`Из ${data.bookings.withSmsSent} получивших SMS`}
                icon={MessageSquare}
              />
              <StatCard
                title="Конверсия ответов"
                value={`${data.rates.responseRate}%`}
                subtitle="От получивших SMS"
                icon={Percent}
                valueClassName={data.rates.responseRate >= 50 ? "text-green-600 dark:text-green-400" : data.rates.responseRate >= 30 ? "text-yellow-600 dark:text-yellow-400" : "text-red-600 dark:text-red-400"}
              />
            </>
          ) : null}
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <MessageSquare className="h-5 w-5" />
                Ответы клиентов
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {isLoading ? (
                <div className="space-y-3">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : data ? (
                <>
                  <div className="flex items-center justify-between p-3 rounded-lg bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800">
                    <div className="flex items-center gap-3">
                      <CheckCircle2 className="h-5 w-5 text-green-600 dark:text-green-400" />
                      <div>
                        <div className="font-medium text-green-800 dark:text-green-300">Подтвердили (1)</div>
                        <div className="text-sm text-green-600 dark:text-green-400">
                          {data.smsStats.responses.total > 0 
                            ? `${Math.round((data.smsStats.responses.confirm / data.smsStats.responses.total) * 100)}% от ответивших`
                            : '0% от ответивших'}
                        </div>
                      </div>
                    </div>
                    <div className="text-2xl font-bold text-green-700 dark:text-green-300">
                      {data.smsStats.responses.confirm}
                    </div>
                  </div>

                  <div className="flex items-center justify-between p-3 rounded-lg bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800">
                    <div className="flex items-center gap-3">
                      <ArrowRightLeft className="h-5 w-5 text-yellow-600 dark:text-yellow-400" />
                      <div>
                        <div className="font-medium text-yellow-800 dark:text-yellow-300">Перенос (2)</div>
                        <div className="text-sm text-yellow-600 dark:text-yellow-400">
                          {data.smsStats.responses.total > 0 
                            ? `${Math.round((data.smsStats.responses.transfer / data.smsStats.responses.total) * 100)}% от ответивших`
                            : '0% от ответивших'}
                        </div>
                      </div>
                    </div>
                    <div className="text-2xl font-bold text-yellow-700 dark:text-yellow-300">
                      {data.smsStats.responses.transfer}
                    </div>
                  </div>

                  <div className="flex items-center justify-between p-3 rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800">
                    <div className="flex items-center gap-3">
                      <Ban className="h-5 w-5 text-red-600 dark:text-red-400" />
                      <div>
                        <div className="font-medium text-red-800 dark:text-red-300">Отмена (3)</div>
                        <div className="text-sm text-red-600 dark:text-red-400">
                          {data.smsStats.responses.total > 0 
                            ? `${Math.round((data.smsStats.responses.cancel / data.smsStats.responses.total) * 100)}% от ответивших`
                            : '0% от ответивших'}
                        </div>
                      </div>
                    </div>
                    <div className="text-2xl font-bold text-red-700 dark:text-red-300">
                      {data.smsStats.responses.cancel}
                    </div>
                  </div>

                  <div className="flex items-center justify-between p-3 rounded-lg bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-700">
                    <div className="flex items-center gap-3">
                      <Clock className="h-5 w-5 text-gray-500" />
                      <div>
                        <div className="font-medium text-gray-700 dark:text-gray-300">Не ответили</div>
                        <div className="text-sm text-gray-500">Ожидают или проигнорировали</div>
                      </div>
                    </div>
                    <div className="text-2xl font-bold text-gray-600 dark:text-gray-400">
                      {data.smsStats.noResponse}
                    </div>
                  </div>
                </>
              ) : null}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Users className="h-5 w-5" />
                Статусы записей
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {isLoading ? (
                <div className="space-y-3">
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                  <Skeleton className="h-12 w-full" />
                </div>
              ) : data ? (
                <>
                  <div className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Ожидают подтверждения</span>
                      <span className="font-medium">{data.statuses.waiting}</span>
                    </div>
                    <Progress 
                      value={data.bookings.total > 0 ? (data.statuses.waiting / data.bookings.total) * 100 : 0} 
                      className="h-2 bg-yellow-100 dark:bg-yellow-900/30"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Подтверждённые</span>
                      <span className="font-medium">{data.statuses.confirmed}</span>
                    </div>
                    <Progress 
                      value={data.bookings.total > 0 ? (data.statuses.confirmed / data.bookings.total) * 100 : 0} 
                      className="h-2"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Пришли на приём</span>
                      <span className="font-medium">{data.statuses.attended}</span>
                    </div>
                    <Progress 
                      value={data.bookings.total > 0 ? (data.statuses.attended / data.bookings.total) * 100 : 0} 
                      className="h-2 bg-green-100 dark:bg-green-900/30"
                    />
                  </div>

                  <div className="space-y-2">
                    <div className="flex justify-between text-sm">
                      <span className="text-muted-foreground">Не пришли</span>
                      <span className="font-medium">{data.statuses.noShow}</span>
                    </div>
                    <Progress 
                      value={data.bookings.total > 0 ? (data.statuses.noShow / data.bookings.total) * 100 : 0} 
                      className="h-2 bg-red-100 dark:bg-red-900/30"
                    />
                  </div>

                  <div className="pt-4 border-t">
                    <div className="grid grid-cols-2 gap-4 text-center">
                      <div>
                        <div className="text-2xl font-bold text-primary">
                          {data.bookings.total > 0 
                            ? Math.round(((data.statuses.confirmed + data.statuses.attended) / data.bookings.total) * 100)
                            : 0}%
                        </div>
                        <div className="text-xs text-muted-foreground">Успешность записей</div>
                      </div>
                      <div>
                        <div className="text-2xl font-bold text-destructive">
                          {data.bookings.total > 0 
                            ? Math.round((data.statuses.noShow / data.bookings.total) * 100)
                            : 0}%
                        </div>
                        <div className="text-xs text-muted-foreground">Неявки</div>
                      </div>
                    </div>
                  </div>
                </>
              ) : null}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <TrendingUp className="h-5 w-5" />
              Охват SMS-рассылки
            </CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <div className="space-y-4">
                <Skeleton className="h-8 w-full" />
                <Skeleton className="h-20 w-full" />
              </div>
            ) : data ? (
              <div className="space-y-4">
                <div className="flex items-center gap-4">
                  <div className="flex-1">
                    <div className="flex justify-between mb-2">
                      <span className="text-sm font-medium">Получили SMS</span>
                      <span className="text-sm text-muted-foreground">
                        {data.bookings.withSmsSent} из {data.bookings.total} записей
                      </span>
                    </div>
                    <Progress 
                      value={data.bookings.total > 0 ? (data.bookings.withSmsSent / data.bookings.total) * 100 : 0} 
                      className="h-3"
                    />
                  </div>
                  <div className="text-2xl font-bold w-20 text-right">
                    {data.bookings.total > 0 
                      ? Math.round((data.bookings.withSmsSent / data.bookings.total) * 100)
                      : 0}%
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4">
                  <div className="flex items-center gap-3 p-3 rounded-lg bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800">
                    <Mail className="h-8 w-8 text-blue-500" />
                    <div>
                      <div className="text-xl font-bold text-blue-700 dark:text-blue-300">{data.bookings.withSmsSent}</div>
                      <div className="text-xs text-blue-600 dark:text-blue-400">Получили SMS</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 p-3 rounded-lg bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800">
                    <MailOpen className="h-8 w-8 text-green-500" />
                    <div>
                      <div className="text-xl font-bold text-green-700 dark:text-green-300">{data.smsStats.responses.total}</div>
                      <div className="text-xs text-green-600 dark:text-green-400">Ответили</div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 p-3 rounded-lg bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-700">
                    <Users className="h-8 w-8 text-gray-500" />
                    <div>
                      <div className="text-xl font-bold text-gray-700 dark:text-gray-300">{data.bookings.withoutSms}</div>
                      <div className="text-xs text-gray-500">Без SMS</div>
                    </div>
                  </div>
                </div>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
