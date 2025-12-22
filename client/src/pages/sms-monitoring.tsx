import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useSearch, useLocation } from "wouter";
import { MessageSquare, Webhook, Settings, Send, ArrowUpRight, ArrowDownLeft, Percent, MessageCircle, Phone, Copy, Check, Wifi, WifiOff, Plus, Trash2, RefreshCw, User, Download, Loader2, ExternalLink } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { SmsTemplate, SmsMessage, BookingRecord, Company, SmsAutoReplyTemplate } from "@shared/schema";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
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
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState('');
  const [newTemplateContent, setNewTemplateContent] = useState('');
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

  // Fetch SMS templates
  const { data: templatesResponse } = useQuery<{ success: boolean; data: SmsTemplate[] }>({
    queryKey: ['/api/sms/templates'],
  });

  // Fetch companies for auto-reply configuration
  const { data: companiesResponse } = useQuery<{ success: boolean; data: Company[] }>({
    queryKey: ['/api/companies'],
  });

  // Fetch auto-reply templates configuration
  const { data: autoRepliesResponse } = useQuery<{ success: boolean; data: SmsAutoReplyTemplate[] }>({
    queryKey: ['/api/sms/auto-replies'],
  });

  const messages = messagesResponse?.data || [];
  const templates = templatesResponse?.data || [];
  const companies = companiesResponse?.data || [];
  const autoReplies = autoRepliesResponse?.data || [];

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

  // Create template mutation
  const createTemplateMutation = useMutation({
    mutationFn: async (data: { name: string; content: string }) => {
      const response = await apiRequest('POST', '/api/sms/templates', data);
      return response.json();
    },
    onSuccess: () => {
      toast({ title: "Шаблон создан" });
      setTemplateDialogOpen(false);
      setNewTemplateName('');
      setNewTemplateContent('');
      queryClient.invalidateQueries({ queryKey: ['/api/sms/templates'] });
    },
    onError: (error: any) => {
      toast({ title: "Ошибка", description: error.message, variant: "destructive" });
    },
  });

  // Delete template mutation
  const deleteTemplateMutation = useMutation({
    mutationFn: async (id: number) => {
      const response = await apiRequest('DELETE', `/api/sms/templates/${id}`);
      return response.json();
    },
    onSuccess: () => {
      toast({ title: "Шаблон удален" });
      queryClient.invalidateQueries({ queryKey: ['/api/sms/templates'] });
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

  // Save auto-reply template mutation
  const saveAutoReplyMutation = useMutation({
    mutationFn: async (data: { companyId: number; action: string; templateId: number | null }) => {
      const response = await apiRequest('POST', '/api/sms/auto-replies', data);
      return response.json();
    },
    onSuccess: () => {
      toast({ title: "Автоответ сохранён" });
      queryClient.invalidateQueries({ queryKey: ['/api/sms/auto-replies'] });
    },
    onError: (error: any) => {
      toast({ title: "Ошибка", description: error.message, variant: "destructive" });
    },
  });

  // Helper to get current template for company + action
  const getAutoReplyTemplateId = (companyId: number, action: string): number | null => {
    const autoReply = autoReplies.find(ar => ar.companyId === companyId && ar.action === action);
    return autoReply?.templateId ?? null;
  };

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
          <TabsTrigger value="settings" data-testid="tab-settings">
            <Settings className="h-4 w-4 mr-2" />
            Настройки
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

        <TabsContent value="settings" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <MessageSquare className="h-5 w-5" />
                Шаблоны сообщений
              </CardTitle>
              <CardDescription>
                Управляйте шаблонами для быстрой отправки SMS
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Button onClick={() => setTemplateDialogOpen(true)} data-testid="button-new-template">
                <Plus className="h-4 w-4 mr-2" />
                Новый шаблон
              </Button>

              {templates.length === 0 ? (
                <p className="text-muted-foreground text-center py-8">
                  Нет шаблонов. Создайте первый шаблон для быстрой отправки SMS.
                </p>
              ) : (
                <div className="space-y-3">
                  {templates.map((template) => (
                    <div 
                      key={template.id} 
                      className="flex items-start justify-between gap-4 p-4 rounded-lg border"
                      data-testid={`template-item-${template.id}`}
                    >
                      <div className="flex-1 min-w-0">
                        <h4 className="font-medium">{template.name}</h4>
                        <p className="text-sm text-muted-foreground mt-1">{template.content}</p>
                      </div>
                      <Button 
                        size="icon" 
                        variant="ghost"
                        onClick={() => deleteTemplateMutation.mutate(template.id)}
                        data-testid={`button-delete-template-${template.id}`}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <MessageCircle className="h-5 w-5" />
                Автоответы по филиалам
              </CardTitle>
              <CardDescription>
                Настройте автоматические ответы на цифровые коды для каждого филиала
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <p className="text-sm text-muted-foreground">
                Когда клиент отвечает цифрой (1, 2 или 3), система автоматически отправляет соответствующий шаблон в зависимости от филиала записи.
              </p>
              
              {companies.length === 0 ? (
                <p className="text-muted-foreground text-center py-4">
                  Загрузка филиалов...
                </p>
              ) : (
                <div className="space-y-4">
                  {companies.map((company) => (
                    <div 
                      key={company.id} 
                      className="p-4 rounded-lg border space-y-3"
                      data-testid={`auto-reply-company-${company.id}`}
                    >
                      <h4 className="font-medium">
                        {company.shortTitle || company.publicTitle || company.title}
                        {company.city && <span className="text-muted-foreground ml-2">({company.city})</span>}
                      </h4>
                      
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        <div className="space-y-1">
                          <label className="text-xs text-muted-foreground">Ответ на "1" (подтверждение)</label>
                          <Select
                            value={getAutoReplyTemplateId(company.id, 'confirm')?.toString() || "none"}
                            onValueChange={(value) => {
                              saveAutoReplyMutation.mutate({
                                companyId: company.id,
                                action: 'confirm',
                                templateId: value === "none" ? null : parseInt(value),
                              });
                            }}
                          >
                            <SelectTrigger data-testid={`select-auto-reply-${company.id}-confirm`}>
                              <SelectValue placeholder="Выберите шаблон" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">Не отправлять</SelectItem>
                              {templates.filter(t => t.isActive).map((template) => (
                                <SelectItem key={template.id} value={template.id.toString()}>
                                  {template.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        
                        <div className="space-y-1">
                          <label className="text-xs text-muted-foreground">Ответ на "2" (перенос)</label>
                          <Select
                            value={getAutoReplyTemplateId(company.id, 'transfer')?.toString() || "none"}
                            onValueChange={(value) => {
                              saveAutoReplyMutation.mutate({
                                companyId: company.id,
                                action: 'transfer',
                                templateId: value === "none" ? null : parseInt(value),
                              });
                            }}
                          >
                            <SelectTrigger data-testid={`select-auto-reply-${company.id}-transfer`}>
                              <SelectValue placeholder="Выберите шаблон" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">Не отправлять</SelectItem>
                              {templates.filter(t => t.isActive).map((template) => (
                                <SelectItem key={template.id} value={template.id.toString()}>
                                  {template.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        
                        <div className="space-y-1">
                          <label className="text-xs text-muted-foreground">Ответ на "3" (позвонить)</label>
                          <Select
                            value={getAutoReplyTemplateId(company.id, 'cancel')?.toString() || "none"}
                            onValueChange={(value) => {
                              saveAutoReplyMutation.mutate({
                                companyId: company.id,
                                action: 'cancel',
                                templateId: value === "none" ? null : parseInt(value),
                              });
                            }}
                          >
                            <SelectTrigger data-testid={`select-auto-reply-${company.id}-cancel`}>
                              <SelectValue placeholder="Выберите шаблон" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">Не отправлять</SelectItem>
                              {templates.filter(t => t.isActive).map((template) => (
                                <SelectItem key={template.id} value={template.id.toString()}>
                                  {template.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Settings className="h-5 w-5" />
                Настройки шлюза
              </CardTitle>
              <CardDescription>
                Настройте подключение к TextBee
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              {connectionStatus.connected ? (
                <div className="flex items-center gap-3 p-4 rounded-lg bg-green-500/10 border border-green-500/20">
                  <Wifi className="h-5 w-5 text-green-600" />
                  <div>
                    <p className="font-medium text-green-700 dark:text-green-400">Подключено</p>
                    <p className="text-sm text-muted-foreground">
                      Ваше устройство подключено и готово к отправке SMS
                    </p>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-3 p-4 rounded-lg bg-yellow-500/10 border border-yellow-500/20">
                  <WifiOff className="h-5 w-5 text-yellow-600" />
                  <div>
                    <p className="font-medium text-yellow-700 dark:text-yellow-400">
                      {connectionStatus.testMode ? "Тестовый режим" : "Отключено"}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {connectionStatus.message}
                    </p>
                  </div>
                </div>
              )}

              <Separator />

              <div className="space-y-4">
                <div>
                  <label className="text-sm font-medium mb-2 block">ID устройства</label>
                  <div className="flex gap-2">
                    <Input 
                      value={connectionStatus.deviceId || "Не настроено"} 
                      readOnly 
                      className="font-mono"
                      data-testid="input-device-id"
                    />
                    <Button 
                      size="icon" 
                      variant="outline"
                      onClick={() => {
                        if (connectionStatus.deviceId) {
                          navigator.clipboard.writeText(connectionStatus.deviceId);
                          toast({ title: "Скопировано" });
                        }
                      }}
                      disabled={!connectionStatus.deviceId}
                      data-testid="button-copy-device-id"
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={templateDialogOpen} onOpenChange={setTemplateDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Новый шаблон</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <label className="text-sm font-medium mb-2 block">Название</label>
              <Input
                value={newTemplateName}
                onChange={(e) => setNewTemplateName(e.target.value)}
                placeholder="Например: Подтверждение записи"
                data-testid="input-new-template-name"
              />
            </div>
            <div>
              <label className="text-sm font-medium mb-2 block">Текст сообщения</label>
              <Textarea
                value={newTemplateContent}
                onChange={(e) => setNewTemplateContent(e.target.value)}
                placeholder="Введите текст шаблона..."
                rows={4}
                data-testid="textarea-new-template-content"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTemplateDialogOpen(false)}>
              Отмена
            </Button>
            <Button
              onClick={() => {
                if (newTemplateName.trim() && newTemplateContent.trim()) {
                  createTemplateMutation.mutate({
                    name: newTemplateName.trim(),
                    content: newTemplateContent.trim(),
                  });
                }
              }}
              disabled={!newTemplateName.trim() || !newTemplateContent.trim() || createTemplateMutation.isPending}
            >
              {createTemplateMutation.isPending ? "Сохранение..." : "Сохранить"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <BookingDetailDialog
        booking={selectedBooking}
        open={bookingDialogOpen}
        onOpenChange={setBookingDialogOpen}
      />
    </div>
  );
}
