import { useQuery, useMutation } from "@tanstack/react-query";
import { StatCard } from "@/components/stat-card";
import { StatsLoadingSkeleton } from "@/components/loading-skeleton";
import { Users, UserCheck, UserX, Phone, Calendar, Search, RefreshCw, Eye, FileQuestion } from "lucide-react";
import { useState, useEffect } from "react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

interface LocalClient {
  id: number;
  phoneNormalized: string;
  phoneRaw: string | null;
  yclientsClientId: number | null;
  name: string;
  email: string | null;
  totalBookings: number;
  attendedBookings: number;
  noShowBookings: number;
  confirmedBookings: number;
  cancelledBookings: number;
  firstSeenAt: string;
  lastSeenAt: string;
  createdAt: string;
  updatedAt: string;
}

interface ClientsResponse {
  success: boolean;
  data: LocalClient[];
}

interface ClientsStatsResponse {
  success: boolean;
  data: {
    totalClients: number;
    totalBookings: number;
    totalAttended: number;
    totalNoShow: number;
  };
}

interface ClientWithBookings {
  client: LocalClient;
  bookings: any[];
}

interface ClientDetailResponse {
  success: boolean;
  data: ClientWithBookings;
}

function formatPhone(phone: string): string {
  if (phone.length === 12 && phone.startsWith('+7')) {
    return `${phone.slice(0, 2)} (${phone.slice(2, 5)}) ${phone.slice(5, 8)}-${phone.slice(8, 10)}-${phone.slice(10, 12)}`;
  }
  return phone;
}

function formatDate(dateString: string): string {
  try {
    const date = new Date(dateString);
    return format(date, 'd MMM yyyy', { locale: ru });
  } catch {
    return dateString;
  }
}

export default function ClientsPage() {
  const [searchQuery, setSearchQuery] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedClientId, setSelectedClientId] = useState<number | null>(null);
  const { toast } = useToast();

  // Debounce search with proper cleanup
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery), 300);
    return () => clearTimeout(timer);
  }, [searchQuery]);

  // Query для статистики (общие цифры по всем клиентам)
  const { data: statsResponse } = useQuery<ClientsStatsResponse>({
    queryKey: ['/api/clients/stats'],
  });

  const { data: clientsResponse, isLoading, error } = useQuery<ClientsResponse>({
    queryKey: ['/api/clients', debouncedSearch],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (debouncedSearch) params.set('search', debouncedSearch);
      params.set('limit', '100');
      const response = await fetch(`/api/clients?${params.toString()}`);
      if (!response.ok) throw new Error('Failed to fetch clients');
      return response.json();
    },
  });

  const { data: clientDetailResponse, isLoading: isLoadingDetail } = useQuery<ClientDetailResponse>({
    queryKey: ['/api/clients', selectedClientId],
    queryFn: async () => {
      const response = await fetch(`/api/clients/${selectedClientId}`);
      if (!response.ok) throw new Error('Failed to fetch client');
      return response.json();
    },
    enabled: selectedClientId !== null,
  });

  const migrateMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest('POST', '/api/clients/migrate');
      return response.json();
    },
    onSuccess: (data) => {
      toast({
        title: "Миграция завершена",
        description: data.message || `Создано: ${data.data?.created || 0}, уже было: ${data.data?.updated || 0}`,
      });
      queryClient.invalidateQueries({ queryKey: ['/api/clients'] });
      queryClient.invalidateQueries({ queryKey: ['/api/clients/stats'] });
    },
    onError: (error: any) => {
      toast({
        title: "Ошибка миграции",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const clients = clientsResponse?.data || [];
  const stats = statsResponse?.data;
  
  // Используем общую статистику по ВСЕМ клиентам (не только отображаемым)
  const totalClients = stats?.totalClients ?? clients.length;
  const totalBookings = stats?.totalBookings ?? clients.reduce((sum, c) => sum + c.totalBookings, 0);
  const totalAttended = stats?.totalAttended ?? clients.reduce((sum, c) => sum + c.attendedBookings, 0);
  const totalNoShow = stats?.totalNoShow ?? clients.reduce((sum, c) => sum + c.noShowBookings, 0);

  if (isLoading) {
    return (
      <div className="p-6 space-y-6">
        <h1 className="text-2xl font-bold">Клиенты</h1>
        <StatsLoadingSkeleton />
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-6 space-y-6">
        <h1 className="text-2xl font-bold">Клиенты</h1>
        <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
          <div className="flex h-24 w-24 items-center justify-center rounded-full bg-muted/50 mb-6">
            <FileQuestion className="h-12 w-12 text-muted-foreground" />
          </div>
          <h3 className="text-xl font-semibold mb-2">Ошибка загрузки</h3>
          <p className="text-base text-muted-foreground max-w-md mb-6">
            Не удалось загрузить список клиентов
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold" data-testid="text-page-title">Клиенты</h1>
        <Button
          onClick={() => migrateMutation.mutate()}
          disabled={migrateMutation.isPending}
          variant="outline"
          data-testid="button-migrate-clients"
        >
          <RefreshCw className={`h-4 w-4 mr-2 ${migrateMutation.isPending ? 'animate-spin' : ''}`} />
          {migrateMutation.isPending ? 'Миграция...' : 'Миграция из записей'}
        </Button>
      </div>

      <div className="grid gap-4 grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Всего клиентов"
          value={totalClients}
          icon={Users}
          description="Уникальные номера"
        />
        <StatCard
          title="Всего записей"
          value={totalBookings}
          icon={Calendar}
          description="Из базы"
        />
        <StatCard
          title="Успешных"
          value={totalAttended}
          icon={UserCheck}
          colorScheme="success"
          description="Пришел на прием"
        />
        <StatCard
          title="Не пришел"
          value={totalNoShow}
          icon={UserX}
          colorScheme="danger"
          description="Пропущено записей"
        />
      </div>

      <Card>
        <CardHeader>
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div>
              <CardTitle>Список клиентов</CardTitle>
              <CardDescription>Все клиенты с историей записей</CardDescription>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Поиск по имени или телефону..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-9"
                data-testid="input-search-clients"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {clients.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
              <div className="flex h-24 w-24 items-center justify-center rounded-full bg-muted/50 mb-6">
                <Users className="h-12 w-12 text-muted-foreground" />
              </div>
              <h3 className="text-xl font-semibold mb-2">Клиенты не найдены</h3>
              <p className="text-base text-muted-foreground max-w-md mb-6">
                {debouncedSearch 
                  ? "Попробуйте изменить поисковый запрос" 
                  : "Нажмите 'Миграция из записей' для загрузки клиентов"
                }
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Клиент</TableHead>
                    <TableHead>Телефон</TableHead>
                    <TableHead className="text-center">Записей</TableHead>
                    <TableHead className="text-center">Пришел</TableHead>
                    <TableHead className="text-center">Не пришел</TableHead>
                    <TableHead>Первый визит</TableHead>
                    <TableHead>Последний визит</TableHead>
                    <TableHead></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {clients.map((client) => {
                    const successRate = client.totalBookings > 0 
                      ? Math.round((client.attendedBookings / client.totalBookings) * 100)
                      : 0;
                    
                    return (
                      <TableRow key={client.id} data-testid={`row-client-${client.id}`}>
                        <TableCell>
                          <div className="font-medium">{client.name}</div>
                          {client.email && (
                            <div className="text-sm text-muted-foreground">{client.email}</div>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <Phone className="h-4 w-4 text-muted-foreground" />
                            <span className="font-mono text-sm">{formatPhone(client.phoneNormalized)}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-center">
                          <Badge variant="secondary">{client.totalBookings}</Badge>
                        </TableCell>
                        <TableCell className="text-center">
                          {client.attendedBookings > 0 ? (
                            <Badge variant="default" className="bg-green-600">
                              {client.attendedBookings}
                            </Badge>
                          ) : (
                            <span className="text-muted-foreground">0</span>
                          )}
                        </TableCell>
                        <TableCell className="text-center">
                          {client.noShowBookings > 0 ? (
                            <Badge variant="destructive">{client.noShowBookings}</Badge>
                          ) : (
                            <span className="text-muted-foreground">0</span>
                          )}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {formatDate(client.firstSeenAt)}
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          {formatDate(client.lastSeenAt)}
                        </TableCell>
                        <TableCell>
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => setSelectedClientId(client.id)}
                            data-testid={`button-view-client-${client.id}`}
                          >
                            <Eye className="h-4 w-4" />
                          </Button>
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

      <Dialog open={selectedClientId !== null} onOpenChange={() => setSelectedClientId(null)}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {clientDetailResponse?.data?.client?.name || 'Клиент'}
            </DialogTitle>
            <DialogDescription>
              {clientDetailResponse?.data?.client?.phoneNormalized 
                ? formatPhone(clientDetailResponse.data.client.phoneNormalized) 
                : ''
              }
            </DialogDescription>
          </DialogHeader>
          
          {isLoadingDetail ? (
            <div className="py-8 text-center text-muted-foreground">Загрузка...</div>
          ) : clientDetailResponse?.data ? (
            <div className="space-y-4">
              <div className="grid grid-cols-4 gap-4">
                <div className="text-center p-3 bg-muted rounded-lg">
                  <div className="text-2xl font-bold">{clientDetailResponse.data.client.totalBookings}</div>
                  <div className="text-xs text-muted-foreground">Записей</div>
                </div>
                <div className="text-center p-3 bg-green-50 dark:bg-green-950 rounded-lg">
                  <div className="text-2xl font-bold text-green-600">{clientDetailResponse.data.client.attendedBookings}</div>
                  <div className="text-xs text-muted-foreground">Пришел</div>
                </div>
                <div className="text-center p-3 bg-red-50 dark:bg-red-950 rounded-lg">
                  <div className="text-2xl font-bold text-red-600">{clientDetailResponse.data.client.noShowBookings}</div>
                  <div className="text-xs text-muted-foreground">Не пришел</div>
                </div>
                <div className="text-center p-3 bg-blue-50 dark:bg-blue-950 rounded-lg">
                  <div className="text-2xl font-bold text-blue-600">{clientDetailResponse.data.client.confirmedBookings}</div>
                  <div className="text-xs text-muted-foreground">Подтвердил</div>
                </div>
              </div>
              
              <div>
                <h4 className="font-medium mb-2">История записей</h4>
                {clientDetailResponse.data.bookings.length === 0 ? (
                  <div className="text-center py-4 text-muted-foreground">
                    Записей пока нет
                  </div>
                ) : (
                  <div className="space-y-2 max-h-64 overflow-y-auto">
                    {clientDetailResponse.data.bookings.slice(0, 20).map((booking: any) => {
                      const bookingDate = new Date(booking.datetime * 1000);
                      const services = (booking.fullData?.services || []).map((s: any) => s.title).join(', ');
                      
                      let statusBadge;
                      if (booking.attendance === 1) {
                        statusBadge = <Badge className="bg-green-600">Пришел</Badge>;
                      } else if (booking.attendance === -1) {
                        statusBadge = <Badge variant="destructive">Не пришел</Badge>;
                      } else if (booking.attendance === 2) {
                        statusBadge = <Badge className="bg-blue-600">Подтвердил</Badge>;
                      } else {
                        statusBadge = <Badge variant="secondary">Ожидание</Badge>;
                      }
                      
                      return (
                        <div key={booking.id} className="flex items-center justify-between p-2 bg-muted rounded-lg">
                          <div>
                            <div className="text-sm font-medium">
                              {format(bookingDate, 'd MMM yyyy, HH:mm', { locale: ru })}
                            </div>
                            <div className="text-xs text-muted-foreground truncate max-w-[250px]">
                              {services || 'Услуга не указана'}
                            </div>
                          </div>
                          {statusBadge}
                        </div>
                      );
                    })}
                    {clientDetailResponse.data.bookings.length > 20 && (
                      <div className="text-center text-sm text-muted-foreground py-2">
                        ...и ещё {clientDetailResponse.data.bookings.length - 20} записей
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
