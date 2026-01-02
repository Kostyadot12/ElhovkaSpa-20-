import { useState, useEffect, useMemo } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useSearch, useLocation } from "wouter";
import {
  MainContainer,
  ChatContainer,
  MessageList,
  Message,
  MessageInput,
  Sidebar,
  Search,
  ConversationList,
  Conversation,
  Avatar,
  ConversationHeader,
  MessageSeparator,
} from "@chatscope/chat-ui-kit-react";
import "@chatscope/chat-ui-kit-styles/dist/default/styles.min.css";
import { RefreshCw, Download, Wifi, WifiOff, ExternalLink, Loader2, ArrowUpRight, ArrowDownLeft, Percent, MessageCircle, Settings2 } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { SmsMessage, BookingRecord } from "@shared/schema";
import { BookingDetailDialog } from "@/components/booking-detail-dialog";

interface SmsChat {
  phone: string;
  clientName: string | null;
  lastMessage: string;
  lastMessageAt: string;
  unreadCount: number;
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

function formatMessageDate(date: Date): string {
  const now = new Date();
  const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
  
  if (diffDays === 0) {
    return 'Сегодня';
  } else if (diffDays === 1) {
    return 'Вчера';
  } else {
    return date.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
  }
}

function getInitials(name: string): string {
  return name.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2);
}

function getAvatarColor(phone: string): string {
  const colors = [
    '#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEAA7',
    '#DDA0DD', '#98D8C8', '#F7DC6F', '#BB8FCE', '#85C1E9'
  ];
  const hash = phone.split('').reduce((acc, char) => acc + char.charCodeAt(0), 0);
  return colors[hash % colors.length];
}

export default function SmsMonitoring() {
  const searchString = useSearch();
  const [, navigate] = useLocation();
  const [selectedPhone, setSelectedPhone] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [bookingDialogOpen, setBookingDialogOpen] = useState(false);
  const [selectedBooking, setSelectedBooking] = useState<BookingRecord | null>(null);
  const [loadingBookings, setLoadingBookings] = useState(false);
  const [initialPhoneHandled, setInitialPhoneHandled] = useState(false);
  const { toast } = useToast();

  const { data: statusResponse } = useQuery<{ 
    success: boolean; 
    data: { connected: boolean; testMode: boolean; deviceId?: string; message: string } 
  }>({
    queryKey: ['/api/sms/status'],
    refetchInterval: 30000,
  });

  const connectionStatus = statusResponse?.data || { connected: false, testMode: true, message: 'Checking...' };

  const { data: chatsResponse, isLoading: chatsLoading } = useQuery<{ success: boolean; data: SmsChat[] }>({
    queryKey: ['/api/sms/chats'],
    refetchInterval: 5000,
  });

  const chats = chatsResponse?.data || [];

  // Query for all messages (for statistics)
  const { data: allMessagesResponse } = useQuery<{ success: boolean; data: SmsMessage[] }>({
    queryKey: ['/api/sms/messages'],
    refetchInterval: 10000,
  });

  const allMessages = allMessagesResponse?.data || [];

  // Query for selected conversation messages (filtered by phone)
  const { data: conversationResponse, isLoading: messagesLoading } = useQuery<{ success: boolean; data: SmsMessage[] }>({
    queryKey: [`/api/sms/messages?phone=${encodeURIComponent(selectedPhone || '')}`],
    enabled: !!selectedPhone,
    refetchInterval: 3000,
  });

  const conversationMessages = useMemo(() => {
    if (!selectedPhone || !conversationResponse?.data) return [];
    return [...conversationResponse.data].sort((a, b) => 
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
  }, [conversationResponse?.data, selectedPhone]);

  const filteredChats = useMemo(() => {
    if (!searchQuery.trim()) return chats;
    const query = searchQuery.toLowerCase();
    return chats.filter(chat => 
      chat.phone.includes(query) || 
      (chat.clientName && chat.clientName.toLowerCase().includes(query))
    );
  }, [chats, searchQuery]);

  const selectedChat = selectedPhone ? chats.find(c => c.phone === selectedPhone) : null;

  useEffect(() => {
    if (initialPhoneHandled) return;
    
    const params = new URLSearchParams(searchString);
    const phoneParam = params.get('phone');
    
    if (phoneParam && chats.length > 0) {
      const normalizedParam = phoneParam.replace(/\D/g, '').slice(-10);
      const matchingChat = chats.find(c => {
        const normalizedConvPhone = c.phone.replace(/\D/g, '').slice(-10);
        return normalizedConvPhone === normalizedParam;
      });
      
      if (matchingChat) {
        setSelectedPhone(matchingChat.phone);
      } else {
        setSelectedPhone(phoneParam);
      }
      
      navigate('/sms-monitoring', { replace: true });
      setInitialPhoneHandled(true);
    }
  }, [searchString, chats, initialPhoneHandled, navigate]);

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
      queryClient.invalidateQueries({ queryKey: ['/api/sms/messages'] });
      queryClient.invalidateQueries({ queryKey: ['/api/sms/chats'] });
    },
    onError: (error: any) => {
      toast({ title: "Ошибка отправки", description: error.message, variant: "destructive" });
    },
  });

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
      queryClient.invalidateQueries({ queryKey: ['/api/sms/chats'] });
    },
    onError: (error: any) => {
      toast({ title: "Ошибка синхронизации", description: error.message, variant: "destructive" });
    },
  });

  const handleSendMessage = (text: string) => {
    if (!selectedPhone || !text.trim()) return;
    sendSmsMutation.mutate({ 
      phone: selectedPhone, 
      message: text.trim(),
      clientName: selectedChat?.clientName || undefined,
    });
  };

  const handleClientClick = async () => {
    if (!selectedPhone) return;
    setLoadingBookings(true);
    try {
      const response = await fetch(`/api/bookings/by-phone/${encodeURIComponent(selectedPhone)}?limit=1`);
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

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  
  const stats = useMemo(() => {
    const allMsgs = allMessages;
    return {
      sentToday: allMsgs.filter(m => m.direction === 'outgoing' && new Date(m.createdAt) >= today).length,
      receivedToday: allMsgs.filter(m => m.direction === 'incoming' && new Date(m.createdAt) >= today).length,
      deliveryRate: allMsgs.length > 0 ? Math.round((allMsgs.filter(m => m.status === 'delivered' || m.status === 'sent').length / allMsgs.length) * 100) : 0,
      totalChats: chats.length,
    };
  }, [allMessages, chats, today]);

  const groupedMessages = useMemo(() => {
    const groups: { date: string; messages: SmsMessage[] }[] = [];
    let currentDate = '';
    
    conversationMessages.forEach(msg => {
      const msgDate = new Date(msg.createdAt).toDateString();
      if (msgDate !== currentDate) {
        currentDate = msgDate;
        groups.push({ date: msgDate, messages: [msg] });
      } else {
        groups[groups.length - 1].messages.push(msg);
      }
    });
    
    return groups;
  }, [conversationMessages]);

  return (
    <div className="space-y-3">
      {/* Compact header with stats */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-4">
          <Badge 
            variant={connectionStatus.connected ? "default" : "secondary"} 
            className={cn("text-xs", connectionStatus.connected ? "bg-green-600" : "")}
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
                {connectionStatus.testMode ? "Тест" : "Откл"}
              </>
            )}
          </Badge>
          <div className="hidden sm:flex items-center gap-3 text-xs text-muted-foreground">
            <span className="flex items-center gap-1">
              <ArrowUpRight className="h-3 w-3" />
              {stats.sentToday}
            </span>
            <span className="flex items-center gap-1">
              <ArrowDownLeft className="h-3 w-3" />
              {stats.receivedToday}
            </span>
            <span className="flex items-center gap-1">
              <Percent className="h-3 w-3" />
              {stats.deliveryRate}%
            </span>
            <span className="flex items-center gap-1">
              <MessageCircle className="h-3 w-3" />
              {stats.totalChats}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => syncSmsMutation.mutate()}
            disabled={syncSmsMutation.isPending || !connectionStatus.connected}
            data-testid="button-sync-sms"
          >
            {syncSmsMutation.isPending ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <Download className="h-4 w-4" />
            )}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/settings')}
            data-testid="button-settings"
          >
            <Settings2 className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {/* Main chat area */}
      <Card className="overflow-hidden p-0">
        <div 
          style={{ 
            height: 'calc(100vh - 180px)',
            minHeight: '500px',
            position: 'relative'
          }}
          className="chatscope-container"
        >
              <MainContainer responsive>
                <Sidebar 
                  position="left" 
                  scrollable={false}
                >
                  <Search 
                    placeholder="Поиск чатов..." 
                    value={searchQuery}
                    onChange={(v) => setSearchQuery(v)}
                    onClearClick={() => setSearchQuery('')}
                    data-testid="input-search-chats"
                  />
                  <ConversationList loading={chatsLoading}>
                    {filteredChats.map((chat) => (
                      <Conversation
                        key={chat.phone}
                        name={chat.clientName || chat.phone}
                        info={chat.lastMessage}
                        lastActivityTime={formatDate(new Date(chat.lastMessageAt))}
                        unreadCnt={chat.unreadCount}
                        active={selectedPhone === chat.phone}
                        onClick={() => setSelectedPhone(chat.phone)}
                        data-testid={`conversation-${chat.phone}`}
                      >
                        <Avatar 
                          name={chat.clientName || chat.phone}
                          src=""
                          style={{ 
                            backgroundColor: getAvatarColor(chat.phone),
                            color: 'white'
                          }}
                        />
                      </Conversation>
                    ))}
                    {filteredChats.length === 0 && !chatsLoading && (
                      <div className="p-8 text-center text-muted-foreground">
                        <MessageCircle className="h-8 w-8 mx-auto mb-2 opacity-50" />
                        <p className="text-sm">
                          {searchQuery ? 'Ничего не найдено' : 'Нет чатов'}
                        </p>
                      </div>
                    )}
                  </ConversationList>
                </Sidebar>

                {selectedPhone && selectedChat ? (
                  <ChatContainer>
                    <ConversationHeader>
                      <ConversationHeader.Back onClick={() => setSelectedPhone(null)} />
                      <Avatar 
                        name={selectedChat.clientName || selectedPhone}
                        src=""
                        style={{ 
                          backgroundColor: getAvatarColor(selectedPhone),
                          color: 'white'
                        }}
                      />
                      <ConversationHeader.Content 
                        userName={selectedChat.clientName || selectedPhone}
                        info={selectedChat.clientName ? selectedPhone : `${conversationMessages.length} сообщений`}
                      />
                      <ConversationHeader.Actions>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={handleClientClick}
                          disabled={loadingBookings}
                          data-testid="button-view-booking"
                        >
                          {loadingBookings ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <ExternalLink className="h-4 w-4" />
                          )}
                        </Button>
                      </ConversationHeader.Actions>
                    </ConversationHeader>
                    
                    <MessageList 
                      loading={messagesLoading}
                      loadingMore={false}
                      typingIndicator={sendSmsMutation.isPending ? <div>Отправка...</div> : null}
                    >
                      {groupedMessages.map((group, groupIndex) => (
                        <div key={group.date}>
                          <MessageSeparator content={formatMessageDate(new Date(group.date))} />
                          {group.messages.map((msg) => (
                            <Message
                              key={msg.id}
                              model={{
                                message: msg.message,
                                sentTime: formatTime(new Date(msg.createdAt)),
                                sender: msg.direction === 'outgoing' ? 'Вы' : (selectedChat.clientName || selectedPhone),
                                direction: msg.direction === 'outgoing' ? 'outgoing' : 'incoming',
                                position: 'single',
                              }}
                            >
                              {msg.direction === 'incoming' && (
                                <Avatar 
                                  name={selectedChat.clientName || selectedPhone}
                                  src=""
                                  style={{ 
                                    backgroundColor: getAvatarColor(selectedPhone),
                                    color: 'white'
                                  }}
                                />
                              )}
                              <Message.Footer 
                                sentTime={formatTime(new Date(msg.createdAt))}
                                sender={msg.status === 'delivered' ? '✓✓' : msg.status === 'sent' ? '✓' : ''}
                              />
                            </Message>
                          ))}
                        </div>
                      ))}
                    </MessageList>
                    
                    <MessageInput 
                      placeholder="Введите сообщение..."
                      onSend={handleSendMessage}
                      disabled={sendSmsMutation.isPending}
                      attachButton={false}
                      data-testid="input-message"
                    />
                  </ChatContainer>
                ) : (
                  <ChatContainer>
                    <div className="flex-1 flex items-center justify-center text-muted-foreground h-full">
                      <div className="text-center">
                        <MessageCircle className="h-16 w-16 mx-auto mb-4 opacity-30" />
                        <h3 className="text-lg font-medium mb-2">Выберите чат</h3>
                        <p className="text-sm">Выберите чат из списка слева для просмотра сообщений</p>
                      </div>
                    </div>
                  </ChatContainer>
                )}
              </MainContainer>
            </div>
          </Card>

      <BookingDetailDialog
        booking={selectedBooking}
        open={bookingDialogOpen}
        onOpenChange={setBookingDialogOpen}
      />

      <style>{`
        .chatscope-container .cs-main-container {
          border: none !important;
          border-radius: 0.5rem;
          overflow: hidden;
        }
        
        .chatscope-container .cs-sidebar {
          background: hsl(var(--card)) !important;
          border-right: 1px solid hsl(var(--border)) !important;
          min-width: 280px !important;
          max-width: 320px !important;
        }
        
        .chatscope-container .cs-chat-container {
          background: hsl(var(--background)) !important;
        }
        
        .chatscope-container .cs-conversation-header {
          background: hsl(var(--card)) !important;
          border-bottom: 1px solid hsl(var(--border)) !important;
        }
        
        .chatscope-container .cs-conversation-header__content {
          color: hsl(var(--foreground)) !important;
        }
        
        .chatscope-container .cs-conversation-header__user-name {
          color: hsl(var(--foreground)) !important;
        }
        
        .chatscope-container .cs-conversation-header__info {
          color: hsl(var(--muted-foreground)) !important;
        }
        
        .chatscope-container .cs-message-list {
          background: hsl(var(--background)) !important;
        }
        
        .chatscope-container .cs-message__content {
          background: hsl(var(--muted)) !important;
          color: hsl(var(--foreground)) !important;
          border-radius: 0.75rem !important;
        }
        
        .chatscope-container .cs-message--outgoing .cs-message__content {
          background: hsl(var(--primary)) !important;
          color: hsl(var(--primary-foreground)) !important;
        }
        
        .chatscope-container .cs-message-input {
          background: hsl(var(--card)) !important;
          border-top: 1px solid hsl(var(--border)) !important;
        }
        
        .chatscope-container .cs-message-input__content-editor-wrapper {
          background: hsl(var(--background)) !important;
          border: 1px solid hsl(var(--border)) !important;
          border-radius: 0.5rem !important;
        }
        
        .chatscope-container .cs-message-input__content-editor {
          background: transparent !important;
          color: hsl(var(--foreground)) !important;
        }
        
        .chatscope-container .cs-search {
          background: hsl(var(--card)) !important;
          border-bottom: 1px solid hsl(var(--border)) !important;
          padding: 0.75rem !important;
        }
        
        .chatscope-container .cs-search__input {
          background: hsl(var(--background)) !important;
          border: 1px solid hsl(var(--border)) !important;
          border-radius: 0.5rem !important;
          color: hsl(var(--foreground)) !important;
        }
        
        .chatscope-container .cs-conversation-list {
          background: hsl(var(--card)) !important;
        }
        
        .chatscope-container .cs-conversation {
          background: transparent !important;
          border-bottom: 1px solid hsl(var(--border)/0.5) !important;
        }
        
        .chatscope-container .cs-conversation:hover {
          background: hsl(var(--accent)) !important;
        }
        
        .chatscope-container .cs-conversation--active {
          background: hsl(var(--accent)) !important;
        }
        
        .chatscope-container .cs-conversation__name {
          color: hsl(var(--foreground)) !important;
        }
        
        .chatscope-container .cs-conversation__info {
          color: hsl(var(--muted-foreground)) !important;
        }
        
        .chatscope-container .cs-conversation__last-activity-time {
          color: hsl(var(--muted-foreground)) !important;
        }
        
        .chatscope-container .cs-message-separator {
          color: hsl(var(--muted-foreground)) !important;
        }
        
        .chatscope-container .cs-message-separator::before,
        .chatscope-container .cs-message-separator::after {
          background: hsl(var(--border)) !important;
        }
        
        .chatscope-container .cs-message__footer {
          color: hsl(var(--muted-foreground)) !important;
        }
        
        .chatscope-container .cs-message--outgoing .cs-message__footer {
          color: hsl(var(--primary-foreground)/0.7) !important;
        }
        
        .chatscope-container .cs-button--send {
          background: hsl(var(--primary)) !important;
          color: hsl(var(--primary-foreground)) !important;
        }
        
        .chatscope-container .cs-button--send:hover {
          background: hsl(var(--primary)/0.9) !important;
        }
        
        .chatscope-container .cs-avatar {
          font-size: 0.75rem !important;
          font-weight: 600 !important;
        }
        
        .chatscope-container .cs-loader {
          color: hsl(var(--primary)) !important;
        }
        
        .dark .chatscope-container .cs-message-input__content-editor-wrapper {
          background: hsl(var(--muted)) !important;
        }
      `}</style>
    </div>
  );
}
