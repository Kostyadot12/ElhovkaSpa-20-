import { useState, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { Phone, User, MapPin, Clock, Calendar, ArrowRightLeft, Download, RefreshCw, MessageSquare } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Progress } from "@/components/ui/progress";
import { DateRangeSelector } from "@/components/date-range-selector";
import { DateRange, DatePreset, DATE_PRESETS } from "@/lib/date-utils";
import { BookingRecord, YClientsApiResponse, Company } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { queryClient, apiRequest } from "@/lib/queryClient";

function formatBookingTime(timestamp: number): string {
  const date = new Date(timestamp * 1000);
  return format(date, "HH:mm", { locale: ru });
}

function formatBookingDate(timestamp: number): string {
  const date = new Date(timestamp * 1000);
  return format(date, "d MMM", { locale: ru });
}

function getDateRangeTimestamps(range: DateRange): { startDate: string; endDate: string } {
  const start = new Date(range.from);
  start.setHours(0, 0, 0, 0);
  const startTimestamp = Math.floor(start.getTime() / 1000);

  const end = new Date(range.to);
  end.setHours(23, 59, 59, 999);
  const endTimestamp = Math.floor(end.getTime() / 1000);

  return {
    startDate: startTimestamp.toString(),
    endDate: endTimestamp.toString(),
  };
}

function formatDateForAPI(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default function Transfers() {
  const todayPreset = DATE_PRESETS.find((p) => p.value === "today");
  const [dateRange, setDateRange] = useState<DateRange>(
    todayPreset?.getRange() || { from: new Date(), to: new Date() }
  );
  const [selectedPreset, setSelectedPreset] = useState<DatePreset>("today");
  const [selectedBooking, setSelectedBooking] = useState<BookingRecord | null>(null);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>("all");
  const [loadProgress, setLoadProgress] = useState<{
    loaded: number;
    total: number;
    percentage: number;
    currentBranch?: string;
    branchIndex?: number;
    totalBranches?: number;
    overallLoaded?: number;
  } | null>(null);
  const { toast } = useToast();

  const { startDate, endDate } = getDateRangeTimestamps(dateRange);

  const { data: companiesResponse } = useQuery<{
    success: boolean;
    data: Company[];
  }>({
    queryKey: ["/api/companies"],
  });

  const companies = companiesResponse?.data || [];
  const companyMap = new Map(
    companies.map((c) => [c.id, c.shortTitle || c.publicTitle || c.title])
  );

  const { data: bookingsResponse, isLoading } = useQuery<
    YClientsApiResponse<BookingRecord[]>
  >({
    queryKey: ["/api/bookings", startDate, endDate, selectedCompanyId],
    queryFn: async () => {
      const queryParams = new URLSearchParams({
        start_date: startDate,
        end_date: endDate,
        count: "1000",
      });

      if (selectedCompanyId !== "all") {
        queryParams.append("company_id", selectedCompanyId);
      }

      const response = await fetch(`/api/bookings?${queryParams.toString()}`);
      if (!response.ok) {
        throw new Error("Failed to fetch bookings");
      }
      return response.json();
    },
  });

  const bookings = bookingsResponse?.data || [];
  const allBookingIds = useMemo(() => bookings.map(b => b.id), [bookings]);
  const allBookingIdsKey = useMemo(() => 
    [...allBookingIds].sort((a, b) => a - b).join(','), 
    [allBookingIds]
  );

  const { data: clientResponsesResponse } = useQuery<{ 
    success: boolean; 
    data: Record<number, string> 
  }>({
    queryKey: ['/api/confirmations/client-responses', allBookingIdsKey],
    queryFn: async () => {
      if (allBookingIds.length === 0) {
        return { success: true, data: {} };
      }
      const response = await apiRequest('POST', '/api/confirmations/client-responses', { bookingIds: allBookingIds });
      return response.json();
    },
    enabled: allBookingIds.length > 0,
    staleTime: 1000 * 10,
    refetchInterval: 10000,
  });
  const clientResponsesMap = clientResponsesResponse?.data || {};

  const transferBookings = useMemo(() => {
    return bookings.filter((b) => {
      return clientResponsesMap[b.id] === 'transfer';
    });
  }, [bookings, clientResponsesMap]);

  const loadFromApiMutation = useMutation({
    mutationFn: async () => {
      const startDateFormatted = formatDateForAPI(dateRange.from);
      const endDateFormatted = formatDateForAPI(dateRange.to);
      
      return new Promise((resolve, reject) => {
        const isAllBranches = selectedCompanyId === "all";
        const endpoint = isAllBranches 
          ? '/api/bookings/load-range-all-branches' 
          : '/api/bookings/load-range';
        
        const requestBody: { start_date: string; end_date: string; company_id?: string } = {
          start_date: startDateFormatted,
          end_date: endDateFormatted,
        };
        
        if (!isAllBranches) {
          requestBody.company_id = selectedCompanyId;
        }
        
        fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestBody),
        })
          .then(response => {
            const reader = response.body?.getReader();
            const decoder = new TextDecoder();
            
            const processStream = async () => {
              if (!reader) {
                reject(new Error('No response body'));
                return;
              }
              
              let buffer = '';
              
              while (true) {
                const { done, value } = await reader.read();
                
                if (done) break;
                
                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n');
                buffer = lines.pop() || '';
                
                for (const line of lines) {
                  if (line.startsWith('data: ')) {
                    try {
                      const data = JSON.parse(line.slice(6));
                      
                      if (data.type === 'progress') {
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
                        resolve(data);
                      } else if (data.type === 'error') {
                        reject(new Error(data.message));
                      }
                    } catch (e) {
                    }
                  }
                }
              }
            };
            
            processStream().catch(reject);
          })
          .catch(reject);
      });
    },
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: ['/api/bookings'] });
      
      const totalLoaded = data.totalLoaded || data.total || 0;
      toast({
        title: "Загрузка завершена",
        description: `Загружено ${totalLoaded} записей`,
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Ошибка загрузки",
        description: error.message,
        variant: "destructive",
      });
    },
    onSettled: () => {
      setLoadProgress(null);
    },
  });

  const handleDateRangeChange = (range: DateRange, preset?: DatePreset) => {
    setDateRange(range);
    setSelectedPreset(preset || "custom");
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold mb-2">Переносы</h1>
        <p className="text-muted-foreground">
          Клиенты, которые запросили перенос записи (ответ "2" на SMS)
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <DateRangeSelector
          value={dateRange}
          onChange={handleDateRangeChange}
          selectedPreset={selectedPreset}
        />

        <Select value={selectedCompanyId} onValueChange={setSelectedCompanyId}>
          <SelectTrigger className="w-[200px]" data-testid="select-company">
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

        <Button
          onClick={() => loadFromApiMutation.mutate()}
          disabled={loadFromApiMutation.isPending}
          data-testid="button-load-from-api"
        >
          {loadFromApiMutation.isPending ? (
            <>
              <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
              Загрузка...
            </>
          ) : (
            <>
              <Download className="mr-2 h-4 w-4" />
              Загрузить с API
            </>
          )}
        </Button>

        <Badge
          variant="secondary"
          className="text-sm"
          data-testid="badge-total-records"
        >
          Переносов: {transferBookings.length}
        </Badge>
      </div>

      {loadProgress && (
        <Card className="border-primary/20 bg-primary/5" data-testid="card-load-progress">
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <RefreshCw className="h-4 w-4 animate-spin text-primary" />
                <span className="font-medium" data-testid="text-load-status">
                  {loadProgress.currentBranch 
                    ? `${loadProgress.currentBranch} (${(loadProgress.branchIndex || 0) + 1}/${loadProgress.totalBranches})`
                    : 'Загрузка данных...'}
                </span>
              </div>
              <span className="text-sm text-muted-foreground">
                {loadProgress.overallLoaded !== undefined 
                  ? `Всего: ${loadProgress.overallLoaded}`
                  : `${loadProgress.loaded} / ${loadProgress.total}`}
              </span>
            </div>
            <Progress value={loadProgress.percentage} className="h-2" />
            <p className="text-xs text-muted-foreground mt-2">
              {loadProgress.percentage}% завершено
            </p>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Card className="border-orange-300 dark:border-orange-700" data-testid="card-stat-transfers">
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-orange-700 dark:text-orange-400">
              Запросы на перенос
            </CardTitle>
            <ArrowRightLeft className="h-4 w-4 text-orange-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-orange-700 dark:text-orange-400">
              {transferBookings.length}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Требуют связи с клиентом
            </p>
          </CardContent>
        </Card>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <RefreshCw className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : transferBookings.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <ArrowRightLeft className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium mb-2">Нет запросов на перенос</h3>
            <p className="text-muted-foreground">
              Здесь будут отображаться записи, по которым клиенты
              <br />
              ответили "2" (перенос) на SMS-подтверждение.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {transferBookings.map((booking) => {
            const clientName =
              booking.client?.name || booking.clients?.[0]?.name || "Клиент не указан";
            const clientPhone =
              booking.client?.phone || booking.clients?.[0]?.phone;
            const services = booking.services || [];
            const serviceNames = services.map((s) => s.title).join(", ");
            const totalCost = services.reduce(
              (sum, s) => sum + (s.cost_to_pay ?? s.cost ?? 0),
              0
            );
            const companyName =
              companyMap.get(booking.company_id) || "Филиал не указан";

            return (
              <Card
                key={booking.id}
                className="border-orange-300 dark:border-orange-700 cursor-pointer hover-elevate"
                onClick={() => setSelectedBooking(booking)}
                data-testid={`card-booking-${booking.id}`}
              >
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <Badge
                      variant="outline"
                      className="bg-orange-50 text-orange-700 border-orange-300 dark:bg-orange-900/20 dark:text-orange-400 dark:border-orange-700"
                    >
                      <ArrowRightLeft className="h-3 w-3 mr-1" />
                      Перенос
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      #{booking.id}
                    </span>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div>
                    <h3 className="font-medium truncate">{clientName}</h3>
                    {clientPhone && (
                      <p className="text-sm text-muted-foreground flex items-center gap-1">
                        <Phone className="h-3 w-3" />
                        {clientPhone}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 text-sm">
                    <Clock className="h-4 w-4 text-muted-foreground" />
                    <span>{formatBookingTime(booking.datetime)}</span>
                    <span className="text-muted-foreground">
                      {formatBookingDate(booking.datetime)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-sm">
                    <MapPin className="h-4 w-4 text-muted-foreground" />
                    <span className="truncate">{companyName}</span>
                  </div>

                  {serviceNames && (
                    <p className="text-xs text-muted-foreground truncate">
                      {serviceNames}
                    </p>
                  )}

                  {totalCost > 0 && (
                    <p className="text-sm font-medium">{totalCost} ₽</p>
                  )}

                  <div className="pt-2 border-t">
                    <p className="text-xs text-orange-600 dark:text-orange-400 flex items-center gap-1">
                      <MessageSquare className="h-3 w-3" />
                      Клиент запросил перенос
                    </p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog
        open={!!selectedBooking}
        onOpenChange={() => setSelectedBooking(null)}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Детали записи (перенос)</DialogTitle>
          </DialogHeader>
          {selectedBooking && (
            <ScrollArea className="max-h-[60vh]">
              <div className="space-y-4">
                <div className="flex items-center gap-3">
                  <div className="h-12 w-12 rounded-full bg-orange-100 dark:bg-orange-900/30 flex items-center justify-center">
                    <User className="h-6 w-6 text-orange-600 dark:text-orange-400" />
                  </div>
                  <div>
                    <h3 className="font-medium">
                      {selectedBooking.client?.name ||
                        selectedBooking.clients?.[0]?.name ||
                        "Клиент не указан"}
                    </h3>
                    <p className="text-sm text-muted-foreground">
                      {selectedBooking.client?.phone ||
                        selectedBooking.clients?.[0]?.phone ||
                        "Телефон не указан"}
                    </p>
                  </div>
                </div>

                <div className="p-3 bg-orange-50 dark:bg-orange-900/20 rounded-lg border border-orange-200 dark:border-orange-800">
                  <p className="text-sm text-orange-700 dark:text-orange-400 flex items-center gap-2">
                    <ArrowRightLeft className="h-4 w-4" />
                    Клиент запросил перенос записи
                  </p>
                  <p className="text-xs text-orange-600 dark:text-orange-500 mt-1">
                    Свяжитесь с клиентом для уточнения нового времени
                  </p>
                </div>

                <Separator />

                <div className="grid gap-3">
                  <div className="flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-muted-foreground" />
                    <span>
                      {format(
                        new Date(selectedBooking.datetime * 1000),
                        "d MMMM yyyy, HH:mm",
                        { locale: ru }
                      )}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-muted-foreground" />
                    <span>
                      {companyMap.get(selectedBooking.company_id) ||
                        "Филиал не указан"}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <User className="h-4 w-4 text-muted-foreground" />
                    <span>
                      Мастер: {selectedBooking.staff?.name || "Не указан"}
                    </span>
                  </div>
                </div>

                <Separator />

                <div>
                  <h4 className="font-medium mb-2">Услуги</h4>
                  <div className="space-y-2">
                    {selectedBooking.services?.map((service, idx) => (
                      <div
                        key={idx}
                        className="flex justify-between text-sm"
                      >
                        <span>{service.title}</span>
                        <span className="font-medium">
                          {service.cost_to_pay ?? service.cost ?? 0} ₽
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                <Badge className="bg-orange-100 text-orange-700 border-orange-300 dark:bg-orange-900/20 dark:text-orange-400">
                  <ArrowRightLeft className="h-3 w-3 mr-1" />
                  Запрос на перенос
                </Badge>
              </div>
            </ScrollArea>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
