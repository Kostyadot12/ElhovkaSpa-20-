import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { Phone, User, MapPin, Clock, Calendar, ArrowRightLeft, RefreshCw, MessageSquare, X, ExternalLink } from "lucide-react";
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

export default function Transfers() {
  const [selectedTransfer, setSelectedTransfer] = useState<SmsMessage | null>(null);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>("all");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const { toast } = useToast();
  const { markTransfersSeen } = useNotificationsContext();

  useEffect(() => {
    markTransfersSeen();
  }, [markTransfersSeen]);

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

  const { data: transfersResponse, isLoading, refetch } = useQuery<{
    success: boolean;
    data: SmsMessage[];
  }>({
    queryKey: ["/api/transfers"],
    refetchInterval: 30000,
  });

  const allTransfers = transfersResponse?.data || [];
  
  const transfers = useMemo(() => {
    if (selectedCompanyId === "all") return allTransfers;
    return allTransfers.filter(t => t.companyId === parseInt(selectedCompanyId, 10));
  }, [allTransfers, selectedCompanyId]);

  const bookingIds = useMemo(() => 
    transfers.map(t => t.bookingId).filter((id): id is number => id !== null),
    [transfers]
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
      const response = await apiRequest("POST", `/api/transfers/${bookingId}/ignore`);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/transfers"] });
      toast({
        title: "Перенос скрыт",
        description: "Запись убрана из списка переносов",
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
        description: "Список переносов обновлён",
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

  const getBookingInfo = (transfer: SmsMessage) => {
    if (!transfer.bookingId) return null;
    return bookingsMap.get(transfer.bookingId);
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold mb-2">Переносы</h1>
        <p className="text-muted-foreground">
          Все заявки на перенос от клиентов. Обработайте каждую и нажмите "Игнор" для удаления.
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
          Переносов: {transfers.length}
        </Badge>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Card className="border-orange-300 dark:border-orange-700" data-testid="card-stat-transfers">
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="text-sm font-medium text-orange-700 dark:text-orange-400">
              Активных заявок
            </CardTitle>
            <ArrowRightLeft className="h-4 w-4 text-orange-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-orange-700 dark:text-orange-400">
              {transfers.length}
            </div>
            <p className="text-xs text-muted-foreground mt-1">
              Требуют обработки
            </p>
          </CardContent>
        </Card>
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-12">
          <RefreshCw className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : transfers.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <ArrowRightLeft className="h-12 w-12 mx-auto text-muted-foreground mb-4" />
            <h3 className="text-lg font-medium mb-2">Нет заявок на перенос</h3>
            <p className="text-muted-foreground">
              Все переносы обработаны! Новые заявки появятся здесь
              <br />
              когда клиенты ответят "2" на SMS.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {transfers.map((transfer) => {
            const booking = getBookingInfo(transfer);
            const clientName = transfer.clientName || booking?.client?.name || booking?.clients?.[0]?.name || "Клиент не указан";
            const clientPhone = transfer.phone || booking?.client?.phone || booking?.clients?.[0]?.phone;
            const companyName = transfer.companyId ? companyMap.get(transfer.companyId) : null;
            const bookingDatetime = booking?.datetime;
            const services = booking?.services || [];
            const serviceNames = services.map((s) => s.title).join(", ");

            return (
              <Card
                key={transfer.id}
                className="border-orange-300 dark:border-orange-700 cursor-pointer hover-elevate relative"
                onClick={() => setSelectedTransfer(transfer)}
                data-testid={`card-transfer-${transfer.id}`}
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
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-muted-foreground hover:text-destructive"
                      onClick={(e) => transfer.bookingId && handleIgnore(transfer.bookingId, e)}
                      disabled={!transfer.bookingId || ignoreMutation.isPending}
                      data-testid={`button-ignore-${transfer.id}`}
                    >
                      <X className="h-4 w-4 mr-1" />
                      Игнор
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

                  {bookingDatetime && (
                    <div className="flex items-center gap-2 text-sm">
                      <Clock className="h-4 w-4 text-muted-foreground" />
                      <span>{formatBookingTime(bookingDatetime)}</span>
                      <span className="text-muted-foreground">
                        {formatBookingDate(bookingDatetime)}
                      </span>
                    </div>
                  )}

                  {companyName && (
                    <div className="flex items-center gap-2 text-sm">
                      <MapPin className="h-4 w-4 text-muted-foreground" />
                      <span className="truncate">{companyName}</span>
                    </div>
                  )}

                  {serviceNames && (
                    <p className="text-xs text-muted-foreground truncate">
                      {serviceNames}
                    </p>
                  )}

                  <div className="pt-2 border-t">
                    <p className="text-xs text-muted-foreground">
                      Заявка: {formatFullDate(transfer.createdAt)}
                    </p>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog
        open={!!selectedTransfer}
        onOpenChange={() => setSelectedTransfer(null)}
      >
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Заявка на перенос</DialogTitle>
          </DialogHeader>
          {selectedTransfer && (
            <ScrollArea className="max-h-[60vh]">
              <div className="space-y-4">
                {(() => {
                  const booking = getBookingInfo(selectedTransfer);
                  const clientName = selectedTransfer.clientName || booking?.client?.name || booking?.clients?.[0]?.name || "Клиент не указан";
                  const clientPhone = selectedTransfer.phone || booking?.client?.phone || booking?.clients?.[0]?.phone;

                  return (
                    <>
                      <div className="flex items-center gap-3">
                        <div className="h-12 w-12 rounded-full bg-orange-100 dark:bg-orange-900/30 flex items-center justify-center">
                          <User className="h-6 w-6 text-orange-600 dark:text-orange-400" />
                        </div>
                        <div>
                          <h3 className="font-medium">{clientName}</h3>
                          <p className="text-sm text-muted-foreground">
                            {clientPhone || "Телефон не указан"}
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

                      {booking && (
                        <>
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
                        </>
                      )}

                      <Separator />

                      <div className="flex gap-2">
                        {selectedTransfer.bookingId && (
                          <Button
                            variant="outline"
                            className="flex-1"
                            onClick={() => {
                              const companyId = selectedTransfer.companyId || 0;
                              window.open(
                                `https://yclients.com/timetable/${companyId}#record=${selectedTransfer.bookingId}`,
                                "_blank"
                              );
                            }}
                            data-testid="button-open-yclients"
                          >
                            <ExternalLink className="h-4 w-4 mr-2" />
                            Открыть в YClients
                          </Button>
                        )}
                        <Button
                          variant="destructive"
                          className="flex-1"
                          onClick={() => {
                            if (selectedTransfer.bookingId) {
                              ignoreMutation.mutate(selectedTransfer.bookingId);
                              setSelectedTransfer(null);
                            }
                          }}
                          disabled={!selectedTransfer.bookingId || ignoreMutation.isPending}
                          data-testid="button-ignore-dialog"
                        >
                          <X className="h-4 w-4 mr-2" />
                          Игнорировать
                        </Button>
                      </div>
                    </>
                  );
                })()}
              </div>
            </ScrollArea>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
