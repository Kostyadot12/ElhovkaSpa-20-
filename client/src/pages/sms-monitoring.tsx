import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useSearch, useLocation } from "wouter";
import { MessageSquare, Webhook, Send, ArrowUpRight, ArrowDownLeft, Percent, MessageCircle, Phone, Copy, Check, RefreshCw, Loader2, ExternalLink, Wifi, WifiOff, Download, User } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { SmsMessage, BookingRecord } from "@shared/schema";
import { BookingDetailDialog } from "@/components/booking-detail-dialog";

interface ClientInfo {
  id: number;
  name: string;
  phone: string;
}

interface SmsConversation {
  phone: string;
  clientName?: string;
  clientId?: number;
  lastMessage: string;
  lastMessageTime: Date;
  messages: SmsMessage[];
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

function formatDate(date: Date): string {
  const now = new Date();
  const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
  
  if (diffDays === 0) {
    return formatTime(date);
  } else if (diffDays === 1) {
    return 'Вчера';
  } else {
    return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
  }
}

function getInitials(name: string): string {
  return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
}

export default function SmsMonitoring() {
  const searchString = useSearch();
  const [, navigate] = useLocation();
  const [selectedPhone, setSelectedPhone] = useState<string | null>(null);
  const [messageInput, setMessageInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [bookingDialogOpen, setBookingDialogOpen] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState<BookingRecord | null>(null);
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [initialPhoneHandled, setInitialPhoneHandled] = useState(false);
  const { toast } = useToast();

  const webhookUrl = `${window.location.origin}/api/sms/webhook`;

  // Fetch TextBee connection status
  const { data: statusResponse } = useQuery<{ 
    success: boolean; 
    data: { connected: boolean; testMode: boolean; deviceId?: string; message: string } 
  }>({
    queryKey: ['/api/sms/status'],
    refetchInterval: 30000, // Check every 30 seconds
  });

  const connectionStatus = statusResponse?.data || { connected: false, testMode: true, message: 'Checking...' };

  // Fetch SMS messages from API
  const { data: messagesResponse, isLoading: messagesLoading } = useQuery<{ success: boolean; data: SmsMessage[] }>({
    queryKey: ['/api/sms/messages'],
    refetchInterval: 5000, // Poll every 5 seconds for real-time updates
  });

  const messages = messagesResponse?.data || [];

  // Group messages by phone into conversations
  const conversations = useMemo(() => {
    const byPhone: Record<string, SmsMessage[]> = {};
    
    messages.forEach(msg => {
      if (!byPhone[msg.phone]) {
        byPhone[msg.phone] = [];
      }
      byPhone[msg.phone].push(msg);
    });
    
    return Object.entries(byPhone).map(([phone, msgs]) => {
      const sortedMsgs = [...msgs].sort((a, b) => 
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
      const lastMsg = sortedMsgs[sortedMsgs.length - 1];
      
      return {
        phone,
        clientName: lastMsg?.clientName || undefined,
        clientId: lastMsg?.clientId || undefined,
        lastMessage: lastMsg?.message || '',
        lastMessageTime: new Date(lastMsg?.createdAt || Date.now()),
        messages: sortedMsgs,
      } as SmsConversation;
    }).sort((a, b) => b.lastMessageTime.getTime() - a.lastMessageTime.getTime());
  }, [messages]);

  const selectedConversation = selectedPhone 
    ? conversations.find(c => c.phone === selectedPhone) 
    : null;

  // Handle phone from URL parameter (for navigation from confirmations page)
  useEffect(() => {
    if (initialPhoneHandled) return;
    
    const params = new URLSearchParams(searchString);
    const phoneParam = params.get('phone');
    
    if (phoneParam && conversations.length > 0) {
      // Find conversation with this phone (normalize for comparison)
      const normalizedParam = phoneParam.replace(/\D/g, '').slice(-10);
      const matchingConversation = conversations.find(c => {
        const normalizedConvPhone = c.phone.replace(/\D/g, '').slice(-10);
        return normalizedConvPhone === normalizedParam;
      });
      
      if (matchingConversation) {
        setSelectedPhone(matchingConversation.phone);
      } else {
        // If no conversation exists, still set the phone so we can start a new chat
        setSelectedPhone(phoneParam);
      }
      
      // Clear the URL parameter after handling
      navigate('/sms-monitoring', { replace: true });
      setInitialPhoneHandled(true);
    }
  }, [searchString, conversations, initialPhoneHandled, navigate]);

  // Send SMS mutation
  const sendSmsMutation = useMutation({
    mutationFn: async (data: { phone: string; message: string; clientName?: string }) => {
      const response = await apiRequest('POST', '/api/sms/send', data);
      return response.json();
    },
    onSuccess: (data: any) => {
      toast({ 
        title: "SMS отправлена", 
        description: data.testMode ? "Тестовый режим - сообщение сохранено" : "Сообщение отправлено успешно" 
      });
      setMessageInput('');
      queryClient.invalidateQueries({ queryKey: ['/api/sms/messages'] });
    },
    onError: (error: any) => {
      toast({ title: "Ошибка отправки", description: error.message, variant: "destructive" });
    },
  });

  // Sync received SMS mutation
  const syncSmsMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest('POST', '/api/sms/sync-received');
      return response.json();
    },
    onSuccess: (data: any) => {
      toast({ 
        title: "Синхронизация завершена", 
        description: data.message || `Добавлено ${data.data?.new || 0} новых сообщений` 
      });
      queryClient.invalidateQueries({ queryKey: ['/api/sms/messages'] });
    },
    onError: (error: any) => {
      toast({ title: "Ошибка синхронизации", description: error.message, variant: "destructive" });
    },
  });

  const handleSendMessage = () => {
    if (!selectedPhone || !messageInput.trim()) return;
    sendSmsMutation.mutate({ 
      phone: selectedPhone, 
      message: messageInput.trim(),
      clientName: selectedConversation?.clientName,
    });
  };

  const handleCopyWebhook = () => {
    navigator.clipboard.writeText(webhookUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Handle clicking on client header to view their booking
  const handleClientClick = async (phone: string) => {
    setLoadingBookings(true);
    try {
      const response = await fetch(`/api/bookings/by-phone/${encodeURIComponent(phone)}?limit=1`);
      const result = await response.json();
      
      if (result.success && result.data && result.data.length > 0) {
        setSelectedBooking(result.data[0] as BookingRecord);
        setBookingDialogOpen(true);
      } else {
        toast({
          title: "Записи не найдены",
          description: "Для этого номера нет записей в системе",
          variant: "destructive",
        });
      }
    } catch (error) {
      toast({
        title: "Ошибка",
        description: "Не удалось загрузить данные о записи",
        variant: "destructive",
      });
    } finally {
      setLoadingBookings(false);
    }
  };

  // Calculate stats
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  
  const stats = {
    sentToday: messages.filter(m => m.direction === 'outgoing' && new Date(m.createdAt) >= today).length,
    receivedToday: messages.filter(m => m.direction === 'incoming' && new Date(m.createdAt) >= today).length,
    deliveryRate: messages.length > 0 ? Math.round((messages.filter(m => m.status === 'delivered' || m.status === 'sent').length / messages.length) * 100) : 0,
    totalMessages: messages.length,
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold mb-2">Мониторинг SMS</h1>
          <p className="text-muted-foreground">
            Отправка и получение SMS сообщений через TextBee
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Badge 
            variant={connectionStatus.connected ? "default" : "secondary"} 
            className={connectionStatus.connected ? "bg-green-600" : ""}
            data-testid="badge-connection-status"
          >
            {connectionStatus.connected ? (
              <>
                <Wifi className="h-3 w-3 mr-1" />
                Подключено
              </>
            ) : (
              <>
                <WifiOff className="h-3 w-3 mr-1" />
                {connectionStatus.testMode ? "Тестовый режим" : "Отключено"}
              </>
            )}
          </Badge>
          <Button
            variant="outline"
            onClick={() => syncSmsMutation.mutate()}
            disabled={syncSmsMutation.isPending || !connectionStatus.connected}
            data-testid="button-sync-sms"
          >
            {syncSmsMutation.isPending ? (
              <>
                <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                Синхронизация...
              </>
            ) : (
              <>
                <Download className="h-4 w-4 mr-2" />
                Синхронизировать
              </>
            )}
          </Button>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
        <Card data-testid="card-stat-sent">
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Отправлено сегодня</CardTitle>
            <ArrowUpRight className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.sentToday}</div>
          </CardContent>
        </Card>

        <Card data-testid="card-stat-received">
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Получено сегодня</CardTitle>
            <ArrowDownLeft className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.receivedToday}</div>
          </CardContent>
        </Card>

        <Card data-testid="card-stat-delivery">
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Доставляемость</CardTitle>
            <Percent className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.deliveryRate}%</div>
          </CardContent>
        </Card>

        <Card data-testid="card-stat-total">
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2">
            <CardTitle className="text-sm font-medium">Всего сообщений</CardTitle>
            <MessageCircle className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.totalMessages}</div>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="chats" className="space-y-4">
        <TabsList data-testid="tabs-sms">
          <TabsTrigger value="chats" data-testid="tab-chats">
            <MessageSquare className="h-4 w-4 mr-2" />
            Чаты
          </TabsTrigger>
          <TabsTrigger value="webhooks" data-testid="tab-webhooks">
            <Webhook className="h-4 w-4 mr-2" />
            Вебхуки
          </TabsTrigger>
        </TabsList>

        <TabsContent value="chats" className="space-y-4">
          <Card className="overflow-hidden">
            <div className="flex h-[500px]">
              <div className="w-80 border-r flex flex-col">
                <div className="p-4 border-b">
                  <div className="relative">
                    <Input 
                      placeholder="Поиск..." 
                      className="pr-10"
                      data-testid="input-search-chats"
                    />
                  </div>
                </div>
                <ScrollArea className="flex-1">
                  {conversations.length === 0 ? (
                    <div className="p-8 text-center text-muted-foreground">
                      <MessageSquare className="h-8 w-8 mx-auto mb-2 opacity-50" />
                      <p className="text-sm">Нет сообщений</p>
                    </div>
                  ) : (
                    conversations.map((conv) => (
                      <div
                        key={conv.phone}
                        className={cn(
                          "flex items-center gap-3 p-4 cursor-pointer hover-elevate transition-colors border-l-2",
                          selectedPhone === conv.phone 
                            ? "bg-muted border-l-primary" 
                            : "border-l-transparent"
                        )}
                        onClick={() => setSelectedPhone(conv.phone)}
                        data-testid={`conversation-${conv.phone}`}
                      >
                        <Avatar className="h-10 w-10">
                          <AvatarFallback className="bg-primary/10 text-primary">
                            {conv.clientName ? getInitials(conv.clientName) : <Phone className="h-4 w-4" />}
                          </AvatarFallback>
                        </Avatar>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              {conv.clientName ? (
                                <span className="font-medium text-sm truncate block" data-testid={`client-name-${conv.phone}`}>
                                  {conv.clientName}
                                </span>
                              ) : (
                                <span className="font-medium text-sm truncate block">{conv.phone}</span>
                              )}
                            </div>
                            <span className="text-xs text-muted-foreground shrink-0">
                              {formatDate(conv.lastMessageTime)}
                            </span>
                          </div>
                          {conv.clientName && (
                            <p className="text-xs text-muted-foreground font-mono truncate">
                              {conv.phone}
                            </p>
                          )}
                          <p className="text-sm text-muted-foreground truncate">
                            {conv.lastMessage}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </ScrollArea>
              </div>

              <div className="flex-1 flex flex-col">
                {selectedConversation ? (
                  <>
                    <div 
                      className="p-4 border-b flex items-center gap-3 cursor-pointer hover-elevate transition-colors"
                      onClick={() => handleClientClick(selectedConversation.phone)}
                      data-testid="client-header-clickable"
                    >
                      <Avatar className="h-10 w-10">
                        <AvatarFallback className="bg-primary/10 text-primary">
                          {loadingBookings ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : selectedConversation.clientName 
                            ? getInitials(selectedConversation.clientName) 
                            : <Phone className="h-4 w-4" />}
                        </AvatarFallback>
                      </Avatar>
                      <div className="flex-1">
                        {selectedConversation.clientName ? (
                          <>
                            <h3 className="font-semibold flex items-center gap-2" data-testid="selected-client-name">
                              {selectedConversation.clientName}
                              <ExternalLink className="h-3 w-3 text-muted-foreground" />
                            </h3>
                            <p className="text-xs text-muted-foreground font-mono">
                              {selectedConversation.phone}
                            </p>
                          </>
                        ) : (
                          <>
                            <h3 className="font-semibold flex items-center gap-2">
                              {selectedConversation.phone}
                              <ExternalLink className="h-3 w-3 text-muted-foreground" />
                            </h3>
                            <p className="text-xs text-muted-foreground">
                              {selectedConversation.messages.length} сообщений
                            </p>
                          </>
                        )}
                      </div>
                      {selectedConversation.clientId && (
                        <Badge variant="secondary" className="shrink-0">
                          <User className="h-3 w-3 mr-1" />
                          ID: {selectedConversation.clientId}
                        </Badge>
                      )}
                    </div>

                    <ScrollArea className="flex-1 p-4">
                      <div className="space-y-4">
                        {selectedConversation.messages.map((msg) => (
                          <div
                            key={msg.id}
                            className={cn(
                              "flex",
                              msg.direction === 'outgoing' ? "justify-end" : "justify-start"
                            )}
                          >
                            <div
                              className={cn(
                                "max-w-[70%] rounded-lg px-4 py-2",
                                msg.direction === 'outgoing'
                                  ? "bg-primary text-primary-foreground"
                                  : "bg-muted"
                              )}
                            >
                              <p className="text-sm">{msg.message}</p>
                              <p className={cn(
                                "text-xs mt-1",
                                msg.direction === 'outgoing' 
                                  ? "text-primary-foreground/70" 
                                  : "text-muted-foreground"
                              )}>
                                {formatTime(new Date(msg.createdAt))}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </ScrollArea>

                    <div className="p-4 border-t">
                      <div className="flex gap-2">
                        <Input
                          placeholder="Введите сообщение..."
                          value={messageInput}
                          onChange={(e) => setMessageInput(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && handleSendMessage()}
                          className="flex-1"
                          data-testid="input-message"
                        />
                        <Button 
                          size="icon" 
                          onClick={handleSendMessage}
                          disabled={sendSmsMutation.isPending || !messageInput.trim()}
                          data-testid="button-send-message"
                        >
                          {sendSmsMutation.isPending ? (
                            <RefreshCw className="h-4 w-4 animate-spin" />
                          ) : (
                            <Send className="h-4 w-4" />
                          )}
                        </Button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="flex-1 flex items-center justify-center text-muted-foreground">
                    <div className="text-center">
                      <MessageSquare className="h-12 w-12 mx-auto mb-4 opacity-50" />
                      <p>Выберите чат для просмотра сообщений</p>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </Card>
        </TabsContent>

        <TabsContent value="webhooks" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Webhook className="h-5 w-5" />
                Настройка вебхуков
              </CardTitle>
              <CardDescription>
                Настройте TextBee для отправки уведомлений
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div>
                <label className="text-sm font-medium mb-2 block">URL вашего вебхука</label>
                <div className="flex gap-2">
                  <Input 
                    value={webhookUrl} 
                    readOnly 
                    className="font-mono text-sm"
                    data-testid="input-webhook-url"
                  />
                  <Button 
                    size="icon" 
                    variant="outline" 
                    onClick={handleCopyWebhook}
                    data-testid="button-copy-webhook"
                  >
                    {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground mt-2">
                  Добавьте этот URL в настройки вебхуков панели TextBee
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Последние события</CardTitle>
              <CardDescription>
                Входящие сообщения от клиентов
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {messages.filter(m => m.direction === 'incoming').length === 0 ? (
                  <p className="text-muted-foreground text-center py-8">
                    Нет входящих сообщений
                  </p>
                ) : (
                  messages.filter(m => m.direction === 'incoming').slice(0, 10).map((msg) => (
                    <div 
                      key={msg.id} 
                      className="flex items-start justify-between gap-4 p-3 rounded-lg bg-muted/50"
                      data-testid={`webhook-event-${msg.id}`}
                    >
                      <div className="flex items-start gap-3">
                        <Badge variant="secondary" className="shrink-0">
                          SMS
                        </Badge>
                        <div>
                          <p className="text-sm font-medium">{msg.clientName || msg.phone}</p>
                          <p className="text-sm text-muted-foreground">
                            {msg.message}
                          </p>
                        </div>
                      </div>
                      <span className="text-xs text-muted-foreground shrink-0">
                        {formatDate(new Date(msg.createdAt))}
                      </span>
                    </div>
                  ))
                )}
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <BookingDetailDialog
        booking={selectedBooking}
        open={bookingDialogOpen}
        onOpenChange={setBookingDialogOpen}
      />
    </div>
  );
}
