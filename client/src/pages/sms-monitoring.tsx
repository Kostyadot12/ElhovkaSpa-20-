import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { MessageSquare, Webhook, Settings, Send, ArrowUpRight, ArrowDownLeft, Percent, MessageCircle, Phone, Copy, Check, Wifi, User } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { apiRequest } from "@/lib/queryClient";

interface ClientInfo {
  id: number;
  name: string;
  phone: string;
}

interface SmsMessage {
  id: string;
  direction: 'incoming' | 'outgoing';
  text: string;
  timestamp: Date;
}

interface SmsConversation {
  id: string;
  phone: string;
  clientName?: string;
  clientId?: number;
  lastMessage: string;
  lastMessageTime: Date;
  unread: boolean;
  messages: SmsMessage[];
}

interface WebhookEvent {
  id: string;
  type: 'sms_received' | 'sms_sent' | 'delivery_report';
  phone: string;
  message?: string;
  timestamp: Date;
}

const mockConversations: SmsConversation[] = [
  {
    id: '1',
    phone: '+79609333413',
    lastMessage: 'Привет, смс вижу',
    lastMessageTime: new Date(Date.now() - 1000 * 60 * 30),
    unread: false,
    messages: [
      { id: '1', direction: 'outgoing', text: 'Привет Костя', timestamp: new Date(Date.now() - 1000 * 60 * 60) },
      { id: '2', direction: 'outgoing', text: 'привет дорого друг', timestamp: new Date(Date.now() - 1000 * 60 * 45) },
      { id: '3', direction: 'incoming', text: 'Привет, смс вижу', timestamp: new Date(Date.now() - 1000 * 60 * 30) },
    ],
  },
  {
    id: '2',
    phone: '+79991234567',
    lastMessage: 'Test message for database persist',
    lastMessageTime: new Date(Date.now() - 1000 * 60 * 60 * 2),
    unread: false,
    messages: [
      { id: '1', direction: 'outgoing', text: 'Test message for database persist', timestamp: new Date(Date.now() - 1000 * 60 * 60 * 2) },
    ],
  },
];

const mockWebhookEvents: WebhookEvent[] = [
  { id: '1', type: 'sms_received', phone: '+79609333413', message: 'Привет, смс вижу', timestamp: new Date(Date.now() - 1000 * 60 * 30) },
  { id: '2', type: 'sms_received', phone: '+79609333413', message: 'Привет, смс вижу', timestamp: new Date(Date.now() - 1000 * 60 * 35) },
  { id: '3', type: 'sms_received', phone: '+79609333413', message: '.', timestamp: new Date(Date.now() - 1000 * 60 * 40) },
  { id: '4', type: 'sms_received', phone: '+79609333413', message: '.', timestamp: new Date(Date.now() - 1000 * 60 * 45) },
];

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
  const [conversations, setConversations] = useState<SmsConversation[]>(mockConversations);
  const [selectedConversation, setSelectedConversation] = useState<SmsConversation | null>(null);
  const [messageInput, setMessageInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [clientsMap, setClientsMap] = useState<Record<string, ClientInfo | null>>({});

  const webhookUrl = `${window.location.origin}/api/webhooks/textbee`;
  const deviceId = '6941471afa641934d1373756';

  // Fetch client info for all phone numbers
  const phones = conversations.map(c => c.phone);
  
  const { data: clientsData } = useQuery<{ success: boolean; data: Record<string, ClientInfo | null> }>({
    queryKey: ['/api/clients/search-by-phones', phones],
    queryFn: async () => {
      const response = await apiRequest('POST', '/api/clients/search-by-phones', { phones });
      return response.json();
    },
    enabled: phones.length > 0,
    staleTime: 1000 * 60 * 5,
  });

  // Update conversations with client names when data arrives
  useEffect(() => {
    if (clientsData?.success && clientsData.data) {
      setClientsMap(clientsData.data);
      
      setConversations(prev => prev.map(conv => {
        const client = clientsData.data[conv.phone];
        if (client) {
          return {
            ...conv,
            clientName: client.name,
            clientId: client.id,
          };
        }
        return conv;
      }));
    }
  }, [clientsData]);

  // Update selected conversation when conversations change
  useEffect(() => {
    if (selectedConversation) {
      const updated = conversations.find(c => c.id === selectedConversation.id);
      if (updated) {
        setSelectedConversation(updated);
      }
    }
  }, [conversations]);

  const handleCopyWebhook = () => {
    navigator.clipboard.writeText(webhookUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const stats = {
    sentToday: 0,
    receivedToday: 0,
    deliveryRate: 0,
    totalMessages: 4,
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold mb-2">Мониторинг SMS</h1>
        <p className="text-muted-foreground">
          Отправка и получение SMS сообщений через TextBee
        </p>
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
                  {conversations.map((conv) => (
                    <div
                      key={conv.id}
                      className={cn(
                        "flex items-center gap-3 p-4 cursor-pointer hover-elevate transition-colors border-l-2",
                        selectedConversation?.id === conv.id 
                          ? "bg-muted border-l-primary" 
                          : "border-l-transparent"
                      )}
                      onClick={() => setSelectedConversation(conv)}
                      data-testid={`conversation-${conv.id}`}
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
                              <span className="font-medium text-sm truncate block" data-testid={`client-name-${conv.id}`}>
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
                      {conv.unread && (
                        <div className="h-2 w-2 rounded-full bg-primary shrink-0" />
                      )}
                    </div>
                  ))}
                </ScrollArea>
              </div>

              <div className="flex-1 flex flex-col">
                {selectedConversation ? (
                  <>
                    <div className="p-4 border-b flex items-center gap-3">
                      <Avatar className="h-10 w-10">
                        <AvatarFallback className="bg-primary/10 text-primary">
                          {selectedConversation.clientName 
                            ? getInitials(selectedConversation.clientName) 
                            : <Phone className="h-4 w-4" />}
                        </AvatarFallback>
                      </Avatar>
                      <div>
                        {selectedConversation.clientName ? (
                          <>
                            <h3 className="font-semibold" data-testid="selected-client-name">
                              {selectedConversation.clientName}
                            </h3>
                            <p className="text-xs text-muted-foreground font-mono">
                              {selectedConversation.phone}
                            </p>
                          </>
                        ) : (
                          <>
                            <h3 className="font-semibold">{selectedConversation.phone}</h3>
                            <p className="text-xs text-muted-foreground">
                              {selectedConversation.messages.length} сообщений
                            </p>
                          </>
                        )}
                      </div>
                      {selectedConversation.clientId && (
                        <Badge variant="secondary" className="ml-auto">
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
                              <p className="text-sm">{msg.text}</p>
                              <p className={cn(
                                "text-xs mt-1",
                                msg.direction === 'outgoing' 
                                  ? "text-primary-foreground/70" 
                                  : "text-muted-foreground"
                              )}>
                                {formatTime(msg.timestamp)}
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
                          className="flex-1"
                          data-testid="input-message"
                        />
                        <Button size="icon" data-testid="button-send-message">
                          <Send className="h-4 w-4" />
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
                Уведомления, полученные от TextBee
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {mockWebhookEvents.length === 0 ? (
                  <p className="text-muted-foreground text-center py-8">
                    Нет событий
                  </p>
                ) : (
                  mockWebhookEvents.map((event) => (
                    <div 
                      key={event.id} 
                      className="flex items-start justify-between gap-4 p-3 rounded-lg bg-muted/50"
                      data-testid={`webhook-event-${event.id}`}
                    >
                      <div className="flex items-start gap-3">
                        <Badge variant="secondary" className="shrink-0">
                          {event.type}
                        </Badge>
                        <div>
                          <p className="text-sm">
                            {event.phone}: {event.message}
                          </p>
                        </div>
                      </div>
                      <span className="text-xs text-muted-foreground shrink-0">
                        {event.timestamp.toLocaleDateString('ru-RU', { 
                          day: 'numeric', 
                          month: 'short' 
                        })}, {formatTime(event.timestamp)}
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
                <Settings className="h-5 w-5" />
                Настройки шлюза
              </CardTitle>
              <CardDescription>
                Настройте подключение к TextBee
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="flex items-center gap-3 p-4 rounded-lg bg-green-500/10 border border-green-500/20">
                <Wifi className="h-5 w-5 text-green-600" />
                <div>
                  <p className="font-medium text-green-700 dark:text-green-400">Подключено</p>
                  <p className="text-sm text-muted-foreground">
                    Ваше устройство подключено и готово к отправке SMS
                  </p>
                </div>
              </div>

              <Separator />

              <div className="space-y-4">
                <div>
                  <label className="text-sm font-medium mb-2 block">API ключ</label>
                  <Input 
                    type="password" 
                    value="••••••••••••••••••" 
                    readOnly 
                    data-testid="input-api-key"
                  />
                  <p className="text-xs text-muted-foreground mt-1">
                    API ключ настроен
                  </p>
                </div>

                <div>
                  <label className="text-sm font-medium mb-2 block">ID устройства</label>
                  <div className="flex gap-2">
                    <Input 
                      value={deviceId} 
                      readOnly 
                      className="font-mono"
                      data-testid="input-device-id"
                    />
                    <Button 
                      size="icon" 
                      variant="outline"
                      onClick={() => {
                        navigator.clipboard.writeText(deviceId);
                      }}
                      data-testid="button-copy-device-id"
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              </div>

              <Separator />

              <div className="flex justify-end">
                <Button variant="outline" data-testid="button-edit-settings">
                  Изменить
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
