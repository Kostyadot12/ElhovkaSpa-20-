import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { Phone, User, MapPin, Clock, Calendar, Ban, RefreshCw, MessageSquare, X, ExternalLink } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { SmsMessage, Company, BookingRecord, YClientsApiResponse } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { useNotificationsContext } from "@/hooks/use-notifications";
import { queryClient, apiRequest } from "@/lib/queryClient";

function formatBookingTime(timestamp: number): string {
  const date = new Date(timestamp * 1000);
  return format(date, "HH:mm", { locale: ru });
}

function formatBookingDate(timestamp: number): string {
  const date = new Date(timestamp * 1000);
  return format(date, "d MMM", { locale: ru });
}

function formatFullDate(date: Date): string {
  return format(date, "d MMMM yyyy, HH:mm", { locale: ru });
}

export default function Cancellations() {
  const [selectedCancellation, setSelectedCancellation] = useState<SmsMessage | null>(null);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>("all");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const { toast } = useToast();
  const { markCancellationsSeen } = useNotificationsContext();

  useEffect(() => {
    markCancellationsSeen();
  }, [markCancellationsSeen]);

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

  const { data: cancellationsResponse, isLoading, refetch } = useQuery<{
    success: boolean;
    data: SmsMessage[];
  }>({
    queryKey: ["/api/cancellations"],
    refetchInterval: 30000,
  });

  const allCancellations = cancellationsResponse?.data || [];
  
  const cancellations = useMemo(() => {
    if (selectedCompanyId === "all") return allCancellations;
    return allCancellations.filter(t => t.companyId === parseInt(selectedCompanyId, 10));
  }, [allCancellations, selectedCompanyId]);

  const bookingIds = useMemo(() => 
    cancellations.map(t => t.bookingId).filter((id): id is number => id !== null),
    [cancellations]
  );

  const { data: bookingsResponse } = useQuery<YClientsApiResponse<BookingRecord[]>>({
    queryKey: ["/api/bookings/by-ids", bookingIds.join(",")],
    queryFn: async () => {
      if (bookingIds.length === 0) return { success: true, data: [] };
      const response = await apiRequest("POST", "/api/bookings/by-ids", { ids: bookingIds });
      return response.json();
    },
    enabled: bookingIds.length > 0,
  });

  const bookingsMap = useMemo(() => {
    const map = new Map<number, BookingRecord>();
    (bookingsResponse?.data || []).forEach(b => map.set(b.id, b));
    return map;
  }, [bookingsResponse]);

  const ignoreMutation = useMutation({
    mutationFn: async (bookingId: number) => {
      const response = await apiRequest("POST", `/api/cancellations/${bookingId}/ignore`);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/cancellations"] });
      toast({
        title: "Отмена скрыта",
        description: "Запись убрана из списка отмен",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Ошибка",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const handleIgnore = (bookingId: number, e: React.MouseEvent) => {
    e.stopPropagation();
    ignoreMutation.mutate(bookingId);
  };

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      await refetch();
      toast({
        title: "Обновлено",
        description: "Список отмен обновлён",
      });
    } catch (error: any) {
      toast({
        title: "Ошибка обновления",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setIsRefreshing(false);
    }
  };

  const getBookingInfo = (cancellation: SmsMessage) => {
    if (!cancellation.bookingId) return null;
    return bookingsMap.get(cancellation.bookingId);
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold mb-2">Отмены</h1>
        <p className="text-muted-foreground">
          Все заявки на отмену от клиентов. Обработайте каждую и нажмите "Игнор" для удаления.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-4">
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
          onClick={handleRefresh}
          disabled={isRefreshing || isLoading}
          variant="outline"
          data-testid="button-refresh"
        >
          {isRefreshing ? (
            <>
              <RefreshCw className="mr-2 h-4 w-4 animate-spin" />
              Обновление...
            </>
          ) : (
            <>
              <RefreshCw className="mr-2 h-4 w-4" />
              Обновить
            </>
          )}
        </Button>

        <Badge
          variant="secondary"
          className="text-sm"
          data-testid="badge-total-records"
        >
          Отмен: {cancellations.length}
        </Badge>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <RefreshCw className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : cancellations.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <Ban className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium mb-2">Нет запросов на отмену</h3>
            <p className="text-muted-foreground">
              Здесь будут отображаться записи, по которым клиенты
              <br />
              ответили "3" (отмена) на SMS-подтверждение.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {cancellations.map((cancellation) => {
            const booking = getBookingInfo(cancellation);
            const clientName = booking?.client?.name || booking?.clients?.[0]?.name || cancellation.clientName || "Клиент не указан";
            const clientPhone = booking?.client?.phone || booking?.clients?.[0]?.phone || cancellation.phone;
            const services = booking?.services || [];
            const serviceNames = services.map((s) => s.title).join(", ");
            const totalCost = services.reduce(
              (sum, s) => sum + (s.cost_to_pay ?? s.cost ?? 0),
              0
            );
            const companyName = cancellation.companyId 
              ? (companyMap.get(cancellation.companyId) || "Филиал не указан")
              : "Филиал не указан";

            return (
              <Card
                key={cancellation.id}
                className="border-red-300 dark:border-red-700 cursor-pointer hover-elevate"
                onClick={() => setSelectedCancellation(cancellation)}
                data-testid={`card-cancellation-${cancellation.id}`}
              >
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <Badge
                      variant="outline"
                      className="bg-red-50 text-red-700 border-red-300 dark:bg-red-900/20 dark:text-red-400 dark:border-red-700"
                    >
                      <Ban className="h-3 w-3 mr-1" />
                      Отмена
                    </Badge>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-6 w-6"
                      onClick={(e) => cancellation.bookingId && handleIgnore(cancellation.bookingId, e)}
                      disabled={!cancellation.bookingId || ignoreMutation.isPending}
                      data-testid={`button-ignore-${cancellation.id}`}
                    >
                      <X className="h-4 w-4" />
                    </Button>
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

                  {booking && (
                    <div className="flex items-center gap-2 text-sm">
                      <Clock className="h-4 w-4 text-muted-foreground" />
                      <span>{formatBookingTime(booking.datetime)}</span>
                      <span className="text-muted-foreground">
                        {formatBookingDate(booking.datetime)}
                      </span>
                    </div>
                  )}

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
                    <p className="text-xs text-red-600 dark:text-red-400 flex items-center gap-1">
                      <MessageSquare className="h-3 w-3" />
                      Клиент запросил отмену
                    </p>
                    {cancellation.handledAt && (
                      <p className="text-xs text-muted-foreground mt-1">
                        {formatFullDate(new Date(cancellation.handledAt))}
                      </p>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog
        open={!!selectedCancellation}
        onOpenChange={() => setSelectedCancellation(null)}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Детали отмены</DialogTitle>
          </DialogHeader>
          {selectedCancellation && (() => {
            const booking = getBookingInfo(selectedCancellation);
            return (
              <ScrollArea className="max-h-[60vh]">
                <div className="space-y-4">
                  <div className="flex items-center gap-3">
                    <div className="h-12 w-12 rounded-full bg-red-100 dark:bg-red-900/30 flex items-center justify-center">
                      <User className="h-6 w-6 text-red-600 dark:text-red-400" />
                    </div>
                    <div>
                      <h3 className="font-medium">
                        {booking?.client?.name || booking?.clients?.[0]?.name || selectedCancellation.clientName || "Клиент не указан"}
                      </h3>
                      <p className="text-sm text-muted-foreground">
                        {booking?.client?.phone || booking?.clients?.[0]?.phone || selectedCancellation.phone}
                      </p>
                    </div>
                  </div>

                  <div className="p-3 bg-red-50 dark:bg-red-900/20 rounded-lg border border-red-200 dark:border-red-800">
                    <p className="text-sm text-red-700 dark:text-red-400 flex items-center gap-2">
                      <Ban className="h-4 w-4" />
                      Клиент запросил отмену записи
                    </p>
                    <p className="text-xs text-red-600 dark:text-red-500 mt-1">
                      Обработайте отмену в системе YClients
                    </p>
                  </div>

                  {booking && (
                    <>
                      <Separator />
                      <div className="grid gap-3">
                        <div className="flex items-center gap-2">
                          <Calendar className="h-4 w-4 text-muted-foreground" />
                          <span>
                            {format(
                              new Date(booking.datetime * 1000),
                              "d MMMM yyyy, HH:mm",
                              { locale: ru }
                            )}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <MapPin className="h-4 w-4 text-muted-foreground" />
                          <span>
                            {companyMap.get(booking.company_id) || "Филиал не указан"}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <User className="h-4 w-4 text-muted-foreground" />
                          <span>
                            Мастер: {booking.staff?.name || "Не указан"}
                          </span>
                        </div>
                      </div>

                      <Separator />

                      <div>
                        <h4 className="font-medium mb-2">Услуги</h4>
                        <div className="space-y-2">
                          {booking.services?.map((service, idx) => (
                            <div key={idx} className="flex justify-between text-sm">
                              <span>{service.title}</span>
                              <span className="font-medium">
                                {service.cost_to_pay ?? service.cost ?? 0} ₽
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </>
                  )}

                  <div className="flex gap-2 pt-4">
                    {booking && (
                      <Button
                        variant="outline"
                        className="flex-1"
                        onClick={() => {
                          window.open(`https://yclients.com/record/${booking.company_id}/${booking.id}`, '_blank');
                        }}
                        data-testid="button-open-yclients"
                      >
                        <ExternalLink className="h-4 w-4 mr-2" />
                        Открыть в YClients
                      </Button>
                    )}
                    <Button
                      variant="default"
                      className="flex-1"
                      onClick={() => {
                        if (selectedCancellation.bookingId) {
                          ignoreMutation.mutate(selectedCancellation.bookingId);
                          setSelectedCancellation(null);
                        }
                      }}
                      disabled={!selectedCancellation.bookingId || ignoreMutation.isPending}
                      data-testid="button-ignore-dialog"
                    >
                      <X className="h-4 w-4 mr-2" />
                      Игнор
                    </Button>
                  </div>
                </div>
              </ScrollArea>
            );
          })()}
        </DialogContent>
      </Dialog>
    </div>
  );
}
