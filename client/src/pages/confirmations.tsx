import { useState, useEffect, useMemo, useRef } from "react";
import { useQuery, useMutation, useIsFetching } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { Phone, User, MapPin, Clock, Calendar, CheckCircle2, XCircle, AlertCircle, Download, RefreshCw, MessageSquare, MessageCircle, Send, Plus, X, ThumbsUp, Users, ArrowRightLeft, Ban, ExternalLink, Timer } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { DateRangeSelector } from "@/components/date-range-selector";
import { BookingDetailDialog } from "@/components/booking-detail-dialog";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { DateRange, DatePreset, DATE_PRESETS, formatDateForAPI, getDateRangeTimestamps } from "@/lib/date-utils";
import { BookingRecord, getBookingStatus, SmsTemplate } from "@shared/schema";
import { cn, maskPhone, formatBookingTime, formatBookingDate } from "@/lib/utils";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface YClientsApiResponse<T> {
  success: boolean;
  data: T;
  meta?: { total_count?: number };
}

interface CompanyData {
  id: number;
  title: string;
  publicTitle?: string;
  shortTitle?: string;
  city: string;
  address?: string;
  phone?: string;
  timezoneOffset?: number;
}

type ConfirmationStatus = 'waiting' | 'confirmed' | 'attended' | 'no-show';

function getConfirmationColor(status: ConfirmationStatus): string {
  switch (status) {
    case 'waiting':
      return 'bg-yellow-100 dark:bg-yellow-900/30 border-yellow-300 dark:border-yellow-700';
    case 'confirmed':
    case 'attended':
      return 'bg-green-100 dark:bg-green-900/30 border-green-300 dark:border-green-700';
    case 'no-show':
      return 'bg-red-100 dark:bg-red-900/30 border-red-300 dark:border-red-700';
    default:
      return 'bg-muted border-border';
  }
}

function formatShortTimeAgo(date: Date): string {
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return "1 мин назад";
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} ч назад`;
  const days = Math.floor(hours / 24);
  return `${days} д назад`;
}

function getStatusBadgeVariant(status: ConfirmationStatus): { className: string; label: string; icon: typeof CheckCircle2 } {
  switch (status) {
    case 'waiting':
      return { 
        className: 'bg-yellow-500/20 text-yellow-700 dark:text-yellow-400 border-yellow-500/30', 
        label: 'Ожидает',
        icon: AlertCircle
      };
    case 'confirmed':
      return { 
        className: 'bg-green-500/20 text-green-700 dark:text-green-400 border-green-500/30', 
        label: 'Подтверждён',
        icon: CheckCircle2
      };
    case 'attended':
      return { 
        className: 'bg-green-500/20 text-green-700 dark:text-green-400 border-green-500/30', 
        label: 'Пришёл',
        icon: CheckCircle2
      };
    case 'no-show':
      return { 
        className: 'bg-red-500/20 text-red-700 dark:text-red-400 border-red-500/30', 
        label: 'Не пришёл',
        icon: XCircle
      };
    default:
      return { 
        className: 'bg-muted text-muted-foreground', 
        label: 'Неизвестно',
        icon: AlertCircle
      };
  }
}

export default function Confirmations() {
  const [, navigate] = useLocation();
  const todayPreset = DATE_PRESETS.find(p => p.value === "today");
  const [dateRange, setDateRange] = useState<DateRange>(todayPreset?.getRange() || { from: new Date(), to: new Date() });
  const [selectedPreset, setSelectedPreset] = useState<DatePreset>("today");
  const [selectedBooking, setSelectedBooking] = useState<BookingRecord | null>(null);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>("all");
  const [smsDialogOpen, setSmsDialogOpen] = useState(false);
  const [smsBooking, setSmsBooking] = useState<BookingRecord | null>(null);
  const [smsMessage, setSmsMessage] = useState("");
  const [enableAutoActions, setEnableAutoActions] = useState(true);
  const [showNewTemplate, setShowNewTemplate] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState("");
  const [newTemplateContent, setNewTemplateContent] = useState("");
  const [bulkSmsDialogOpen, setBulkSmsDialogOpen] = useState(false);
  const [bulkSmsMessage, setBulkSmsMessage] = useState("");
  const [bulkEnableAutoActions, setBulkEnableAutoActions] = useState(true);
  const [isSendingQuickSms, setIsSendingQuickSms] = useState(false);
  const [showOnlyWithoutSms, setShowOnlyWithoutSms] = useState(false);
  
  // SMS Автопилот - имитация ручной работы оператора
  const [autopilotActive, setAutopilotActive] = useState(false);
  const [autopilotQueue, setAutopilotQueue] = useState<BookingRecord[]>([]);
  const [autopilotCurrentIndex, setAutopilotCurrentIndex] = useState(0);
  const [autopilotCountdown, setAutopilotCountdown] = useState(0);
  const [autopilotStatus, setAutopilotStatus] = useState<'idle' | 'sending' | 'waiting' | 'completed' | 'stopped'>('idle');
  const [autopilotLastResult, setAutopilotLastResult] = useState<{ success: boolean; name: string; error?: string } | null>(null);
  const autopilotTimerRef = useRef<NodeJS.Timeout | null>(null);
  const autopilotCountdownRef = useRef<NodeJS.Timeout | null>(null);
  const autopilotAbortRef = useRef(false);
  
  // SMS Напоминания - повторная рассылка тем, кто не ответил
  const [reminderActive, setReminderActive] = useState(false);
  const [reminderQueue, setReminderQueue] = useState<BookingRecord[]>([]);
  const [reminderCurrentIndex, setReminderCurrentIndex] = useState(0);
  const [reminderCountdown, setReminderCountdown] = useState(0);
  const [reminderStatus, setReminderStatus] = useState<'idle' | 'sending' | 'waiting' | 'completed' | 'stopped'>('idle');
  const [reminderLastResult, setReminderLastResult] = useState<{ success: boolean; name: string; error?: string } | null>(null);
  const reminderTimerRef = useRef<NodeJS.Timeout | null>(null);
  const reminderCountdownRef = useRef<NodeJS.Timeout | null>(null);
  const reminderAbortRef = useRef(false);
  const [reminderCandidatesCount, setReminderCandidatesCount] = useState(0);
  
  // Состояния для пре-генерации SMS при открытии диалога
  const [isGeneratingMessage, setIsGeneratingMessage] = useState(false);
  const [generationError, setGenerationError] = useState<string | null>(null);
  
  const { toast } = useToast();

  // Состояние для диалога чата с клиентом
  const [chatDialogOpen, setChatDialogOpen] = useState(false);
  const [chatPhone, setChatPhone] = useState("");
  const [chatClientName, setChatClientName] = useState("");
  const [chatMessage, setChatMessage] = useState("");

  const openClientChat = (phone: string, clientName?: string) => {
    setChatPhone(phone);
    setChatClientName(clientName || "Клиент");
    setChatDialogOpen(true);
  };

  const { startDate, endDate } = getDateRangeTimestamps(dateRange);

  const { data: companiesResponse } = useQuery<{
    success: boolean;
    data: Array<CompanyData>;
  }>({
    queryKey: ['/api/companies'],
    staleTime: 1000 * 60 * 10,
  });

  const companies = companiesResponse?.data || [];
  const companyMap = new Map(companies.map(c => [c.id, c.shortTitle || c.publicTitle || c.title]));
  const companyDataMap = new Map(companies.map(c => [c.id, c]));
  
  const getTimezoneOffset = (companyId: number): number => {
    const company = companyDataMap.get(companyId);
    return company?.timezoneOffset ?? 3;
  };

  // Remove medical service codes like A14.01.013 from service titles
  const cleanServiceCode = (title: string): string => {
    return title.replace(/\b[A-ZА-Я]\d{2}\.\d{2,3}\.\d{3}\b\s*/gi, '').trim();
  };

  // Сервисные записи - это записи для блокировки окна (без клиента И без услуги)
  const isServiceBooking = (booking: BookingRecord): boolean => {
    const hasClient = !!(booking.client?.id || booking.clients?.[0]?.id);
    const hasServices = !!(booking.services && booking.services.length > 0);
    // Сервисная запись = нет клиента И нет услуги
    return !hasClient && !hasServices;
  };

  const substituteMacros = (template: string, booking: BookingRecord): string => {
    const clientName = booking.client?.name || booking.clients?.[0]?.name || "Клиент";
    const company = companyDataMap.get(booking.company_id);
    // Combine all services and clean their titles from medical codes
    const allServices = booking.services || [];
    const cleanedTitles = allServices.map(s => cleanServiceCode(s.title || '')).filter(t => t);
    const serviceTitle = cleanedTitles.length > 0 ? cleanedTitles.join(' ') : "услуга";
    const servicePrice = allServices.reduce((sum, s) => sum + (s.cost || 0), 0);
    const formattedPrice = servicePrice > 0 ? `${servicePrice} ₽` : "";
    
    const timezoneOffset = getTimezoneOffset(booking.company_id);
    const formattedDate = formatBookingDate(booking.datetime, timezoneOffset, "d MMMM");
    const formattedTime = formatBookingTime(booking.datetime, timezoneOffset);
    
    return template
      .replace(/{client_name}/g, clientName)
      .replace(/{visit_date}/g, formattedDate)
      .replace(/{visit_time}/g, formattedTime)
      .replace(/{service_title}/g, serviceTitle)
      .replace(/{service_price}/g, formattedPrice)
      .replace(/{branch_name}/g, company?.shortTitle || company?.publicTitle || company?.title || "Клиника")
      .replace(/{branch_address}/g, company?.address || "")
      .replace(/{branch_phone}/g, company?.phone || "")
      .replace(/{branch_city}/g, company?.city || "");
  };

  const lightQueryKey = ['/api/bookings/light', startDate, endDate, selectedCompanyId];
  const { data: bookingsResponse, isLoading, isFetching: isLightFetching, status: lightQueryStatus } = useQuery<YClientsApiResponse<BookingRecord[]>>({
    queryKey: lightQueryKey,
    queryFn: async () => {
      const queryParams = new URLSearchParams({
        start_date: startDate,
        end_date: endDate,
      });
      
      if (selectedCompanyId !== "all") {
        queryParams.append('company_id', selectedCompanyId);
      }
      
      const response = await fetch(`/api/bookings/light?${queryParams.toString()}`);
      if (!response.ok) {
        throw new Error('Failed to fetch bookings');
      }
      const data = await response.json();
      
      // Конвертируем лёгкие данные в формат BookingRecord
      const bookings = (data.data || []).map((b: any) => {
        const clientData = b.client_name ? { id: b.client_id, name: b.client_name, phone: b.client_phone || '' } : null;
        // Parse services from JSON array and normalize cost to numbers
        const servicesArray = (Array.isArray(b.services) ? b.services : []).map((s: any) => ({
          ...s,
          cost: typeof s.cost === 'number' ? s.cost : (parseFloat(s.cost) || 0)
        }));
        return {
          id: b.id,
          company_id: b.company_id,
          staff_id: b.staff_id,
          created_user_id: b.created_user_id,
          datetime: b.datetime,
          date: b.date,
          attendance: b.attendance ?? 0,
          confirmed: b.confirmed ?? 0,
          seance_length: b.seance_length,
          deleted: b.deleted ?? false,
          paid_full: b.paid_full ?? 0,
          payment_type: b.payment_type || 'unpaid',
          payment_amount: typeof b.payment_amount === 'number' ? b.payment_amount : (parseFloat(b.payment_amount) || 0),
          comment: b.comment || '',
          client: clientData,
          clients: clientData ? [clientData] : [],
          services: servicesArray,
        };
      });
      
      return { success: true, data: bookings, meta: data.meta };
    },
    refetchInterval: 5000, // Автообновление каждые 5 секунд
  });

  const bookingsRaw = bookingsResponse?.data || [];
  
  // Фильтруем сервисные записи (без клиента И без услуги) - они используются для блокировки окна
  const bookings = useMemo(() => 
    bookingsRaw.filter(b => !isServiceBooking(b)), 
    [bookingsRaw]
  );

  // Fetch confirmed booking IDs
  const { data: confirmedIdsResponse } = useQuery<{ success: boolean; data: number[] }>({
    queryKey: ['/api/confirmations/booking-ids'],
    refetchInterval: 5000, // Auto-refresh every 5 seconds
  });
  const confirmedBookingIds = new Set(confirmedIdsResponse?.data || []);

  // SMS Templates query
  const { data: templatesResponse, isLoading: isLoadingTemplates } = useQuery<{ success: boolean; data: SmsTemplate[] }>({
    queryKey: ['/api/sms/templates'],
  });
  const templates = templatesResponse?.data || [];

  // Get waiting bookings IDs for SMS status query (stabilized for queryKey)
  const waitingBookingIds = useMemo(() => {
    return bookings
      .filter(b => getBookingStatus(b) === 'waiting')
      .map(b => b.id);
  }, [bookings]);
  
  // Stabilize queryKey with sorted comma-joined string to prevent unnecessary refetches
  const waitingIdsKey = useMemo(() => 
    [...waitingBookingIds].sort((a, b) => a - b).join(','), 
    [waitingBookingIds]
  );

  // SMS status for bookings
  const { data: smsStatusResponse } = useQuery<{ 
    success: boolean; 
    data: Record<number, { sentAt: string; status: string }> 
  }>({
    queryKey: ['/api/sms/booking-status', waitingIdsKey],
    queryFn: async () => {
      if (waitingBookingIds.length === 0) {
        return { success: true, data: {} };
      }
      const response = await apiRequest('POST', '/api/sms/booking-status', { bookingIds: waitingBookingIds });
      return response.json();
    },
    enabled: waitingBookingIds.length > 0,
    staleTime: 1000 * 5,
    refetchInterval: 5000, // Auto-refresh every 5 seconds
  });
  const smsStatusMap = smsStatusResponse?.data || {};

  // All booking IDs for client responses query
  const allBookingIds = useMemo(() => bookings.map(b => b.id), [bookings]);
  const allBookingIdsKey = useMemo(() => 
    [...allBookingIds].sort((a, b) => a - b).join(','), 
    [allBookingIds]
  );

  // Get client responses (transfer/cancel from SMS)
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
    staleTime: 1000 * 5,
    refetchInterval: 5000,
  });
  const clientResponsesMap = clientResponsesResponse?.data || {};

  // Cooldown period for SMS resend (2 hours in ms)
  const SMS_COOLDOWN_MS = 2 * 60 * 60 * 1000;

  // Query для загрузки сообщений чата с клиентом
  const { data: chatMessagesResponse, isLoading: isLoadingChatMessages } = useQuery<{
    success: boolean;
    data: Array<{
      id: number;
      phone: string;
      message: string;
      direction: 'outgoing' | 'incoming';
      status: string;
      createdAt: string;
    }>;
  }>({
    queryKey: ['/api/sms/messages', chatPhone],
    queryFn: async () => {
      const response = await fetch(`/api/sms/messages?phone=${encodeURIComponent(chatPhone)}`);
      return response.json();
    },
    enabled: chatDialogOpen && !!chatPhone,
    refetchInterval: chatDialogOpen ? 5000 : false, // Авто-обновление каждые 5 секунд когда диалог открыт
  });
  const chatMessages = chatMessagesResponse?.data || [];

  // Mutation для отправки сообщения из чата
  const sendChatMessageMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest('POST', '/api/sms/send', {
        phone: chatPhone,
        message: chatMessage,
        clientName: chatClientName,
      });
      return response.json();
    },
    onSuccess: (result) => {
      if (result.success) {
        setChatMessage("");
        queryClient.invalidateQueries({ queryKey: ['/api/sms/messages', chatPhone] });
        toast({
          title: "Сообщение отправлено",
          description: result.testMode ? "Тестовый режим" : "SMS отправлена успешно",
        });
      } else {
        throw new Error(result.error || "Ошибка отправки");
      }
    },
    onError: (error: Error) => {
      toast({
        title: "Ошибка",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  // State for SMS confirmation dialog
  const [confirmSmsDialogOpen, setConfirmSmsDialogOpen] = useState(false);
  const [pendingSmsBooking, setPendingSmsBooking] = useState<BookingRecord | null>(null);

  // Send SMS mutation
  const sendSmsMutation = useMutation({
    mutationFn: async (data: { 
      phone: string; 
      message: string; 
      bookingId: number; 
      companyId: number;
      clientId?: number; 
      clientName?: string;
      actionMappings?: Record<string, string>;
    }) => {
      const response = await apiRequest('POST', '/api/sms/send', data);
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: "SMS отправлена",
        description: enableAutoActions 
          ? "Сообщение отправлено. При ответе 1/2/3 статус обновится автоматически." 
          : "Сообщение успешно отправлено клиенту",
      });
      setSmsDialogOpen(false);
      setSmsMessage("");
      setSmsBooking(null);
      setConfirmSmsDialogOpen(false);
      setPendingSmsBooking(null);
      queryClient.invalidateQueries({ queryKey: ['/api/sms/messages'] });
      // Invalidate all booking-status queries (prefix match)
      queryClient.invalidateQueries({ 
        predicate: (query) => 
          Array.isArray(query.queryKey) && 
          query.queryKey[0] === '/api/sms/booking-status'
      });
    },
    onError: (error: any) => {
      toast({
        title: "Ошибка",
        description: error.message || "Не удалось отправить SMS",
        variant: "destructive",
      });
      // Reset pending state on error so user can retry
      setConfirmSmsDialogOpen(false);
      setPendingSmsBooking(null);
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
      setShowNewTemplate(false);
      setNewTemplateName("");
      setNewTemplateContent("");
      queryClient.invalidateQueries({ queryKey: ['/api/sms/templates'] });
    },
    onError: (error: any) => {
      toast({ title: "Ошибка", description: error.message, variant: "destructive" });
    },
  });

  // Confirm booking mutation
  const confirmBookingMutation = useMutation({
    mutationFn: async (data: { bookingId: number; companyId: number }) => {
      const response = await apiRequest('POST', '/api/confirmations', data);
      return response.json();
    },
    onSuccess: () => {
      toast({ title: "Запись подтверждена" });
      queryClient.invalidateQueries({ queryKey: ['/api/confirmations/booking-ids'] });
    },
    onError: (error: any) => {
      toast({ title: "Ошибка", description: error.message, variant: "destructive" });
    },
  });

  // Bulk SMS mutation
  const sendBulkSmsMutation = useMutation({
    mutationFn: async (data: { 
      bookings: Array<{
        bookingId: number;
        companyId: number;
        phone: string;
        clientId?: number;
        clientName?: string;
      }>;
      message: string;
      actionMappings?: Record<string, string>;
    }) => {
      const response = await apiRequest('POST', '/api/sms/send-bulk', data);
      return response.json();
    },
    onSuccess: (result: any) => {
      const successCount = result.data?.successCount || 0;
      const failCount = result.data?.failCount || 0;
      toast({
        title: "Массовая отправка завершена",
        description: `Успешно: ${successCount}, Ошибок: ${failCount}`,
      });
      setBulkSmsDialogOpen(false);
      setBulkSmsMessage("");
      queryClient.invalidateQueries({ queryKey: ['/api/sms/messages'] });
    },
    onError: (error: any) => {
      toast({
        title: "Ошибка",
        description: error.message || "Не удалось отправить SMS",
        variant: "destructive",
      });
    },
  });

  const handleCreateTemplate = () => {
    if (!newTemplateName.trim() || !newTemplateContent.trim()) return;
    createTemplateMutation.mutate({
      name: newTemplateName.trim(),
      content: newTemplateContent.trim(),
    });
  };

  // Ref для отслеживания текущего booking при генерации (защита от race conditions)
  const currentGenerationBookingId = useRef<number | null>(null);
  
  const handleOpenSmsDialog = async (booking: BookingRecord, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setSmsBooking(booking);
    setSmsMessage("");
    setGenerationError(null);
    setIsGeneratingMessage(true);
    setSmsDialogOpen(true);
    
    // Сохраняем ID текущего booking для защиты от race conditions
    const bookingId = booking.id;
    currentGenerationBookingId.current = bookingId;
    
    // Автоматически начинаем генерацию уникализированного сообщения
    try {
      // Получаем шаблоны напрямую из queryClient (свежие данные)
      let templatesData: SmsTemplate[] = [];
      
      // Ждём загрузки шаблонов через ensureQueryData (макс 10 секунд)
      console.log('[SMS Dialog] Ensuring templates are loaded...');
      try {
        const result = await queryClient.ensureQueryData<{ success: boolean; data: SmsTemplate[] }>({
          queryKey: ['/api/sms/templates'],
          staleTime: 1000 * 60, // 1 minute
        });
        templatesData = result?.data || [];
      } catch (err) {
        console.error('[SMS Dialog] Failed to load templates:', err);
      }
      
      // Проверяем что диалог всё ещё открыт для того же клиента
      if (currentGenerationBookingId.current !== bookingId) {
        console.log('[SMS Dialog] Booking changed, aborting generation');
        setIsGeneratingMessage(false);
        return;
      }
      
      // Ищем шаблон "Автоподтверждение"
      const autoTemplate = templatesData.find(t => t.name === "Автоподтверждение");
      if (!autoTemplate) {
        setGenerationError("Шаблон 'Автоподтверждение' не найден. Создайте шаблон с таким названием в SMS мониторинге.");
        setIsGeneratingMessage(false);
        return;
      }
      
      console.log('[SMS Dialog] Starting AI uniquification for booking', bookingId);
      
      // Step 1: AI уникализация шаблона
      const uniquifyResponse = await apiRequest('POST', '/api/ai/uniquify-template', {
        template: autoTemplate.content,
      });
      const uniquifyResult = await uniquifyResponse.json();
      
      // Проверяем что диалог всё ещё открыт для того же клиента
      if (currentGenerationBookingId.current !== bookingId) {
        console.log('[SMS Dialog] Booking changed during generation, discarding result');
        setIsGeneratingMessage(false);
        return;
      }
      
      if (!uniquifyResult.success || !uniquifyResult.data?.uniquified) {
        const errorMsg = uniquifyResult.message || uniquifyResult.error || 'Не удалось уникализировать сообщение';
        console.error('[SMS Dialog] AI uniquification failed:', errorMsg);
        setGenerationError(errorMsg);
        setIsGeneratingMessage(false);
        return;
      }
      
      console.log('[SMS Dialog] AI uniquification successful');
      
      // Step 2: Применяем макросы к уникализированному шаблону
      const uniquifiedTemplate = uniquifyResult.data.uniquified;
      const finalMessage = substituteMacros(uniquifiedTemplate, booking);
      
      setSmsMessage(finalMessage);
      setIsGeneratingMessage(false);
      console.log('[SMS Dialog] Message ready for sending');
      
    } catch (error: any) {
      // Проверяем что диалог всё ещё открыт для того же клиента
      if (currentGenerationBookingId.current !== bookingId) {
        setIsGeneratingMessage(false);
        return;
      }
      console.error('[SMS Dialog] Error generating message:', error);
      setGenerationError(error.message || 'Ошибка генерации сообщения');
      setIsGeneratingMessage(false);
    }
  };

  const handleSendSms = () => {
    if (!smsBooking || !smsMessage.trim()) return;
    
    const clientPhone = smsBooking.client?.phone || smsBooking.clients?.[0]?.phone;
    const clientName = smsBooking.client?.name || smsBooking.clients?.[0]?.name;
    const clientId = smsBooking.client?.id || smsBooking.clients?.[0]?.id;
    
    if (!clientPhone) {
      toast({
        title: "Ошибка",
        description: "У клиента не указан номер телефона",
        variant: "destructive",
      });
      return;
    }
    
    // Action mappings for auto-response: 1=confirm, 2=transfer, 3=cancel
    const actionMappings = enableAutoActions ? {
      "1": "confirm",
      "2": "transfer", 
      "3": "cancel"
    } : undefined;
    
    sendSmsMutation.mutate({
      phone: clientPhone,
      message: smsMessage.trim(),
      bookingId: smsBooking.id,
      companyId: smsBooking.company_id,
      clientId,
      clientName,
      actionMappings,
    });
  };

  // Quick SMS send with automatic "Автоподтверждение" template + AI uniquification
  const handleConfirmAndSendSms = async () => {
    if (!pendingSmsBooking) return;
    
    const clientPhone = pendingSmsBooking.client?.phone || pendingSmsBooking.clients?.[0]?.phone;
    const clientName = pendingSmsBooking.client?.name || pendingSmsBooking.clients?.[0]?.name;
    const clientId = pendingSmsBooking.client?.id || pendingSmsBooking.clients?.[0]?.id;
    
    if (!clientPhone) {
      toast({
        title: "Ошибка",
        description: "У клиента не указан номер телефона",
        variant: "destructive",
      });
      // Keep dialog open so user sees the error
      return;
    }
    
    // Check if templates are still loading
    if (isLoadingTemplates) {
      toast({
        title: "Подождите",
        description: "Загрузка шаблонов...",
      });
      return;
    }
    
    // Find template "Автоподтверждение"
    const autoTemplate = templates.find(t => t.name === "Автоподтверждение");
    if (!autoTemplate) {
      toast({
        title: "Ошибка",
        description: "Шаблон 'Автоподтверждение' не найден. Создайте шаблон с таким названием в SMS мониторинге.",
        variant: "destructive",
      });
      // Keep dialog open so user sees the error
      return;
    }
    
    // Action mappings for auto-response: 1=confirm, 2=transfer, 3=cancel
    const actionMappings = {
      "1": "confirm",
      "2": "transfer", 
      "3": "cancel"
    };
    
    setIsSendingQuickSms(true);
    // Dialog stays open during sending - will close on success
    
    try {
      console.log('[SMS] Step 1: Starting AI uniquification (REQUIRED)...');
      // Step 1: Uniquify template via AI (preserves macros and digit block)
      // ВАЖНО: Без успешной уникализации SMS НЕ отправляется
      let templateContent: string;
      
      const uniquifyResponse = await apiRequest('POST', '/api/ai/uniquify-template', {
        template: autoTemplate.content,
        preserveDigitBlock: true,
      });
      const uniquifyResult = await uniquifyResponse.json();
      
      if (!uniquifyResult.success) {
        // Уникализация провалилась - НЕ отправляем шаблонное SMS
        console.error('[SMS] AI uniquification FAILED:', uniquifyResult.message);
        throw new Error(uniquifyResult.message || 'Не удалось уникализировать SMS. Попробуйте ещё раз.');
      }
      
      if (!uniquifyResult.data?.uniquified || !uniquifyResult.data?.aiUsed) {
        // AI не обработал текст - НЕ отправляем
        console.error('[SMS] AI did not process template');
        throw new Error('AI не обработал шаблон. Проверьте настройки AI.');
      }
      
      templateContent = uniquifyResult.data.uniquified;
      console.log('[SMS] Template uniquified successfully, attempts:', uniquifyResult.data.attempts || 1);
      
      // Step 2: Apply macros to (possibly uniquified) template
      console.log('[SMS] Step 2: Applying macros...');
      const message = substituteMacros(templateContent, pendingSmsBooking);
      console.log('[SMS] Message prepared, length:', message.length);
      
      // Step 3: Send SMS
      console.log('[SMS] Step 3: Sending SMS to', clientPhone?.slice(0, 5) + '...');
      const response = await apiRequest('POST', '/api/sms/send', {
        phone: clientPhone,
        message,
        bookingId: pendingSmsBooking.id,
        companyId: pendingSmsBooking.company_id,
        clientId,
        clientName,
        actionMappings,
        skipUniquify: true,
      });
      
      const result = await response.json();
      
      if (result.success) {
        toast({
          title: "SMS отправлена",
          description: result.testMode ? "Тестовый режим - сообщение сохранено" : "Сообщение отправлено успешно",
        });
        queryClient.invalidateQueries({ queryKey: ['/api/sms/messages'] });
        queryClient.invalidateQueries({ queryKey: ['/api/sms/booking-status'] });
        // Close dialog only on success
        setConfirmSmsDialogOpen(false);
        setPendingSmsBooking(null);
      } else {
        throw new Error(result.error || "Ошибка отправки");
      }
    } catch (error: any) {
      toast({
        title: "Ошибка отправки",
        description: error.message || "Не удалось отправить SMS",
        variant: "destructive",
      });
      // Dialog stays open on error - user can retry
    } finally {
      setIsSendingQuickSms(false);
    }
  };

  // ========== SMS АВТОПИЛОТ ==========
  // Функция отправки одного SMS (для автопилота) с retry при 429
  const executeAutopilotSend = async (booking: BookingRecord, retryCount = 0): Promise<{ success: boolean; error?: string }> => {
    const MAX_RETRIES = 3;
    const RETRY_DELAY = 5000; // 5 секунд
    
    const clientPhone = booking.client?.phone || booking.clients?.[0]?.phone;
    const clientName = booking.client?.name || booking.clients?.[0]?.name;
    const clientId = booking.client?.id || booking.clients?.[0]?.id;
    
    if (!clientPhone) {
      return { success: false, error: 'Нет телефона' };
    }
    
    // Загружаем шаблоны если нужно
    const templatesData = queryClient.getQueryData<{ success: boolean; data: SmsTemplate[] }>(['/api/sms/templates']);
    const autoTemplate = templatesData?.data?.find(t => t.name === "Автоподтверждение");
    
    if (!autoTemplate) {
      return { success: false, error: 'Шаблон "Автоподтверждение" не найден' };
    }
    
    try {
      // Step 1: AI уникализация
      const uniquifyResponse = await apiRequest('POST', '/api/ai/uniquify-template', {
        template: autoTemplate.content,
        preserveDigitBlock: true,
      });
      
      // Проверяем на 429 (rate limit)
      if (!uniquifyResponse.ok && uniquifyResponse.status === 429) {
        if (retryCount < MAX_RETRIES) {
          console.log(`[Autopilot] Rate limited (429), retrying in ${RETRY_DELAY/1000}s... (attempt ${retryCount + 1}/${MAX_RETRIES})`);
          await new Promise(resolve => setTimeout(resolve, RETRY_DELAY));
          return executeAutopilotSend(booking, retryCount + 1);
        }
        return { success: false, error: 'Превышен лимит запросов. Попробуйте позже.' };
      }
      
      const uniquifyResult = await uniquifyResponse.json();
      
      if (!uniquifyResult.success || !uniquifyResult.data?.uniquified) {
        return { success: false, error: uniquifyResult.message || 'Ошибка AI уникализации' };
      }
      
      // Step 2: Подстановка макросов
      const message = substituteMacros(uniquifyResult.data.uniquified, booking);
      
      // Step 3: Отправка SMS
      const actionMappings = { "1": "confirm", "2": "transfer", "3": "cancel" };
      const response = await apiRequest('POST', '/api/sms/send', {
        phone: clientPhone,
        message,
        bookingId: booking.id,
        companyId: booking.company_id,
        clientId,
        clientName,
        actionMappings,
        skipUniquify: true,
      });
      
      // Проверяем на 429 (rate limit) при отправке SMS
      if (!response.ok && response.status === 429) {
        if (retryCount < MAX_RETRIES) {
          console.log(`[Autopilot] Rate limited on send (429), retrying in ${RETRY_DELAY/1000}s... (attempt ${retryCount + 1}/${MAX_RETRIES})`);
          await new Promise(resolve => setTimeout(resolve, RETRY_DELAY));
          return executeAutopilotSend(booking, retryCount + 1);
        }
        return { success: false, error: 'Превышен лимит запросов. Попробуйте позже.' };
      }
      
      const result = await response.json();
      
      if (result.success) {
        // Обновляем кеш
        queryClient.invalidateQueries({ queryKey: ['/api/sms/booking-status'] });
        return { success: true };
      } else {
        return { success: false, error: result.error || 'Ошибка отправки' };
      }
    } catch (error: any) {
      // Проверяем если это 429 в виде исключения
      if (error.message?.includes('429') && retryCount < MAX_RETRIES) {
        console.log(`[Autopilot] Rate limited (exception), retrying in ${RETRY_DELAY/1000}s...`);
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAY));
        return executeAutopilotSend(booking, retryCount + 1);
      }
      return { success: false, error: error.message || 'Неизвестная ошибка' };
    }
  };

  // Запуск автопилота
  const startAutopilot = () => {
    // Фильтруем записи с телефонами
    const queueWithPhones = displayBookings.filter(b => {
      const phone = b.client?.phone || b.clients?.[0]?.phone;
      return !!phone;
    });
    
    if (queueWithPhones.length === 0) {
      toast({
        title: "Нет записей",
        description: "Нет записей с телефонами для отправки SMS",
        variant: "destructive",
      });
      return;
    }
    
    setAutopilotQueue(queueWithPhones);
    setAutopilotCurrentIndex(0);
    setAutopilotActive(true);
    setAutopilotStatus('sending');
    setAutopilotLastResult(null);
    autopilotAbortRef.current = false;
    
    // Начинаем с первой записи
    processNextAutopilotItem(queueWithPhones, 0);
  };

  // Остановка автопилота
  const stopAutopilot = () => {
    autopilotAbortRef.current = true;
    if (autopilotTimerRef.current) {
      clearTimeout(autopilotTimerRef.current);
      autopilotTimerRef.current = null;
    }
    if (autopilotCountdownRef.current) {
      clearInterval(autopilotCountdownRef.current);
      autopilotCountdownRef.current = null;
    }
    setAutopilotStatus('stopped');
    setAutopilotActive(false);
    setAutopilotCountdown(0);
  };

  // Обработка следующей записи
  const processNextAutopilotItem = async (queue: BookingRecord[], index: number) => {
    if (autopilotAbortRef.current || index >= queue.length) {
      if (index >= queue.length) {
        setAutopilotStatus('completed');
        toast({
          title: "Автопилот завершён",
          description: `Отправлено ${queue.length} SMS`,
        });
      }
      setAutopilotActive(false);
      return;
    }
    
    const booking = queue[index];
    const clientName = booking.client?.name || booking.clients?.[0]?.name || 'Клиент';
    
    setAutopilotCurrentIndex(index);
    setAutopilotStatus('sending');
    
    // Отправляем SMS
    const result = await executeAutopilotSend(booking);
    
    setAutopilotLastResult({
      success: result.success,
      name: clientName,
      error: result.error,
    });
    
    // Проверяем не была ли остановка
    if (autopilotAbortRef.current) return;
    
    // Если есть следующий - ждём случайный интервал
    if (index + 1 < queue.length) {
      const delay = Math.floor(Math.random() * (120 - 10 + 1)) + 10; // 10-120 секунд
      setAutopilotStatus('waiting');
      setAutopilotCountdown(delay);
      
      // Таймер обратного отсчёта
      autopilotCountdownRef.current = setInterval(() => {
        setAutopilotCountdown(prev => {
          if (prev <= 1) {
            if (autopilotCountdownRef.current) {
              clearInterval(autopilotCountdownRef.current);
              autopilotCountdownRef.current = null;
            }
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
      
      // Таймер следующего действия
      autopilotTimerRef.current = setTimeout(() => {
        if (autopilotCountdownRef.current) {
          clearInterval(autopilotCountdownRef.current);
          autopilotCountdownRef.current = null;
        }
        processNextAutopilotItem(queue, index + 1);
      }, delay * 1000);
    } else {
      // Последний элемент - завершаем
      setAutopilotStatus('completed');
      setAutopilotActive(false);
      toast({
        title: "Автопилот завершён",
        description: `Все ${queue.length} SMS отправлены`,
      });
    }
  };

  // Очистка таймеров при размонтировании
  useEffect(() => {
    return () => {
      if (autopilotTimerRef.current) clearTimeout(autopilotTimerRef.current);
      if (autopilotCountdownRef.current) clearInterval(autopilotCountdownRef.current);
      if (reminderTimerRef.current) clearTimeout(reminderTimerRef.current);
      if (reminderCountdownRef.current) clearInterval(reminderCountdownRef.current);
    };
  }, []);
  // ========== КОНЕЦ АВТОПИЛОТА ==========

  // ========== НАПОМИНАНИЯ (Reminder) ==========
  // Отправка одного напоминания
  const executeReminderSend = async (booking: BookingRecord, retryCount = 0): Promise<{ success: boolean; error?: string }> => {
    const MAX_RETRIES = 3;
    const RETRY_DELAY = 5000;
    
    const clientPhone = booking.client?.phone || booking.clients?.[0]?.phone;
    const clientName = booking.client?.name || booking.clients?.[0]?.name;
    const clientId = booking.client?.id || booking.clients?.[0]?.id;
    
    if (!clientPhone) {
      return { success: false, error: 'Нет телефона' };
    }
    
    // Ищем шаблон напоминания
    const templatesData = queryClient.getQueryData<{ success: boolean; data: SmsTemplate[] }>(['/api/sms/templates']);
    const reminderTemplate = templatesData?.data?.find(t => t.templateType === "reminder" || t.name === "Напоминание о записи");
    
    if (!reminderTemplate) {
      return { success: false, error: 'Шаблон напоминания не найден' };
    }
    
    try {
      // Step 1: AI уникализация
      const uniquifyResponse = await apiRequest('POST', '/api/ai/uniquify-template', {
        template: reminderTemplate.content,
        preserveDigitBlock: true,
      });
      
      if (!uniquifyResponse.ok && uniquifyResponse.status === 429) {
        if (retryCount < MAX_RETRIES) {
          console.log(`[Reminder] Rate limited (429), retrying in ${RETRY_DELAY/1000}s...`);
          await new Promise(resolve => setTimeout(resolve, RETRY_DELAY));
          return executeReminderSend(booking, retryCount + 1);
        }
        return { success: false, error: 'Превышен лимит запросов' };
      }
      
      const uniquifyResult = await uniquifyResponse.json();
      
      if (!uniquifyResult.success || !uniquifyResult.data?.uniquified) {
        return { success: false, error: uniquifyResult.message || 'Ошибка AI уникализации' };
      }
      
      // Step 2: Подстановка макросов
      const message = substituteMacros(uniquifyResult.data.uniquified, booking);
      
      // Step 3: Отправка SMS с purpose=reminder
      const actionMappings = { "1": "confirm", "2": "transfer", "3": "cancel" };
      const response = await apiRequest('POST', '/api/sms/send', {
        phone: clientPhone,
        message,
        bookingId: booking.id,
        companyId: booking.company_id,
        clientId,
        clientName,
        actionMappings,
        skipUniquify: true,
        messagePurpose: 'reminder', // Помечаем как напоминание
      });
      
      if (!response.ok && response.status === 429) {
        if (retryCount < MAX_RETRIES) {
          console.log(`[Reminder] Rate limited on send (429), retrying...`);
          await new Promise(resolve => setTimeout(resolve, RETRY_DELAY));
          return executeReminderSend(booking, retryCount + 1);
        }
        return { success: false, error: 'Превышен лимит запросов' };
      }
      
      const result = await response.json();
      
      if (result.success) {
        queryClient.invalidateQueries({ queryKey: ['/api/sms/booking-status'] });
        return { success: true };
      } else {
        return { success: false, error: result.error || 'Ошибка отправки' };
      }
    } catch (error: any) {
      if (error.message?.includes('429') && retryCount < MAX_RETRIES) {
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAY));
        return executeReminderSend(booking, retryCount + 1);
      }
      return { success: false, error: error.message || 'Ошибка' };
    }
  };

  // Запуск напоминаний (bookings передаётся как параметр чтобы избежать hoisting проблемы)
  // Создаём snapshot очереди в момент запуска чтобы изменения displayBookings не влияли на процесс
  const startReminderWithBookings = async (bookingsToProcess: BookingRecord[]) => {
    const waitingWithSms = bookingsToProcess.filter(b => {
      const status = getBookingStatus(b);
      if (status !== 'waiting') return false;
      
      const phone = b.client?.phone || b.clients?.[0]?.phone;
      if (!phone) return false;
      
      const smsStatus = smsStatusMap[b.id];
      if (!smsStatus || smsStatus.status !== 'sent') return false;
      
      // Исключаем клиентов, которые уже ответили
      const clientResponse = clientResponsesMap[b.id];
      if (clientResponse) return false;
      
      return true;
    });
    
    if (waitingWithSms.length === 0) {
      toast({
        title: "Нет записей для напоминания",
        description: "Все клиенты уже ответили или SMS ещё не отправлялось",
        variant: "destructive",
      });
      return;
    }
    
    setReminderQueue(waitingWithSms);
    setReminderCurrentIndex(0);
    setReminderActive(true);
    setReminderStatus('sending');
    setReminderLastResult(null);
    reminderAbortRef.current = false;
    
    processNextReminderItem(waitingWithSms, 0);
  };

  // Остановка напоминаний
  const stopReminder = () => {
    reminderAbortRef.current = true;
    if (reminderTimerRef.current) {
      clearTimeout(reminderTimerRef.current);
      reminderTimerRef.current = null;
    }
    if (reminderCountdownRef.current) {
      clearInterval(reminderCountdownRef.current);
      reminderCountdownRef.current = null;
    }
    setReminderStatus('stopped');
    setReminderActive(false);
    setReminderCountdown(0);
  };

  // Обработка следующего напоминания
  const processNextReminderItem = async (queue: BookingRecord[], index: number) => {
    if (reminderAbortRef.current || index >= queue.length) {
      if (index >= queue.length) {
        setReminderStatus('completed');
        toast({
          title: "Напоминания отправлены",
          description: `Отправлено ${queue.length} напоминаний`,
        });
      }
      setReminderActive(false);
      return;
    }
    
    const booking = queue[index];
    const clientName = booking.client?.name || booking.clients?.[0]?.name || 'Клиент';
    
    setReminderCurrentIndex(index);
    setReminderStatus('sending');
    
    const result = await executeReminderSend(booking);
    
    setReminderLastResult({
      success: result.success,
      name: clientName,
      error: result.error,
    });
    
    if (reminderAbortRef.current) return;
    
    if (index + 1 < queue.length) {
      const delay = Math.floor(Math.random() * (120 - 10 + 1)) + 10;
      setReminderStatus('waiting');
      setReminderCountdown(delay);
      
      reminderCountdownRef.current = setInterval(() => {
        setReminderCountdown(prev => {
          if (prev <= 1) {
            if (reminderCountdownRef.current) {
              clearInterval(reminderCountdownRef.current);
              reminderCountdownRef.current = null;
            }
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
      
      reminderTimerRef.current = setTimeout(() => {
        if (reminderCountdownRef.current) {
          clearInterval(reminderCountdownRef.current);
          reminderCountdownRef.current = null;
        }
        processNextReminderItem(queue, index + 1);
      }, delay * 1000);
    } else {
      setReminderStatus('completed');
      setReminderActive(false);
      toast({
        title: "Напоминания завершены",
        description: `Все ${queue.length} напоминаний отправлены`,
      });
    }
  };

  // ========== КОНЕЦ НАПОМИНАНИЙ ==========

  const [loadProgress, setLoadProgress] = useState<{
    loaded: number;
    total: number;
    percentage: number;
    currentBranch?: string;
    branchIndex?: number;
    totalBranches?: number;
    overallLoaded?: number;
  } | null>(null);
  
  // Стримящиеся записи (показываются в реальном времени во время загрузки)
  const [streamingBookings, setStreamingBookings] = useState<BookingRecord[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [pendingStreamingClear, setPendingStreamingClear] = useState(false);
  
  // Эффект для плавного перехода от стриминга к финальным данным
  // Ждём когда query завершится (isFetching === false) и статус 'success'
  // Это работает и для пустых результатов (когда bookings.length === 0)
  useEffect(() => {
    if (pendingStreamingClear && !isLightFetching && lightQueryStatus === 'success') {
      // Query успешно завершился - очищаем стриминг состояние
      setIsStreaming(false);
      setStreamingBookings([]);
      setPendingStreamingClear(false);
    }
  }, [pendingStreamingClear, isLightFetching, lightQueryStatus]);

  const loadFromApiMutation = useMutation({
    mutationFn: async () => {
      const startDateFormatted = formatDateForAPI(dateRange.from);
      const endDateFormatted = formatDateForAPI(dateRange.to);
      
      // Начинаем стриминг - очищаем предыдущие данные
      setStreamingBookings([]);
      setIsStreaming(true);
      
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
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(requestBody),
        })
          .then(response => {
            if (!response.ok) {
              throw new Error('Failed to start loading');
            }

            const reader = response.body?.getReader();
            const decoder = new TextDecoder();

            if (!reader) {
              reject(new Error('No response body'));
              return;
            }

            const processStream = async () => {
              let buffer = '';
              
              try {
                while (true) {
                  const { done, value } = await reader.read();
                  if (done) break;

                  buffer += decoder.decode(value, { stream: true });
                  
                  let newlineIndex;
                  while ((newlineIndex = buffer.indexOf('\n')) !== -1) {
                    const line = buffer.slice(0, newlineIndex).trim();
                    buffer = buffer.slice(newlineIndex + 1);

                    if (line.startsWith('data: ')) {
                      try {
                        const data = JSON.parse(line.slice(6));
                        console.log('[SSE] Received event:', data.type, data);

                        if (data.type === 'progress') {
                          console.log('[SSE Progress]', data.loaded, '/', data.total, '(', data.percentage, '%)');
                          setLoadProgress({
                            loaded: data.loaded,
                            total: data.total,
                            percentage: data.percentage,
                            currentBranch: data.currentBranch,
                            branchIndex: data.branchIndex,
                            totalBranches: data.totalBranches,
                            overallLoaded: data.overallLoaded,
                          });
                        } else if (data.type === 'batch') {
                          // Получили порцию записей - добавляем к стримящимся
                          const batchRecords = (data.records || []).map((b: any) => {
                            const clientData = b.client || (b.clients && b.clients[0]) || {};
                            return {
                              id: b.id,
                              company_id: b.companyId || b.company_id,
                              staff_id: b.staffId || b.staff_id,
                              created_user_id: b.createdUserId || b.created_user_id,
                              datetime: b.datetime,
                              date: b.date,
                              create_date: b.createDate || b.create_date || '',
                              online: b.online ?? false,
                              visit_attendance: b.visitAttendance || b.visit_attendance,
                              length: b.length ?? 0,
                              attendance: b.attendance ?? 0,
                              confirmed: b.confirmed ?? 0,
                              seance_length: b.seanceLength || b.seance_length,
                              deleted: b.deleted ?? false,
                              paid_full: (b.paidFull || b.paid_full) ?? 0,
                              client: clientData.id ? clientData : (b.client || null),
                              clients: b.clients || [],
                              services: b.services || (b.fullData?.services || []),
                              staff: b.staff || b.fullData?.staff,
                              fullData: b.fullData,
                            } as BookingRecord;
                          });
                          setStreamingBookings(prev => [...prev, ...batchRecords]);
                        } else if (data.type === 'complete') {
                          setLoadProgress(null);
                          // isStreaming и streamingBookings будут сброшены в onSuccess после refetch
                          resolve(data);
                          return;
                        } else if (data.type === 'error') {
                          setLoadProgress(null);
                          setIsStreaming(false);
                          setStreamingBookings([]);
                          reject(new Error(data.message));
                          return;
                        }
                      } catch (parseError) {
                        console.warn('Failed to parse SSE line:', line, parseError);
                      }
                    }
                  }
                }
                
                if (buffer.trim()) {
                  const line = buffer.trim();
                  if (line.startsWith('data: ')) {
                    try {
                      const data = JSON.parse(line.slice(6));
                      if (data.type === 'complete') {
                        setLoadProgress(null);
                        resolve(data);
                      }
                    } catch (parseError) {
                      console.warn('Failed to parse final SSE line:', line, parseError);
                    }
                  }
                }
              } catch (error) {
                setLoadProgress(null);
                reject(error);
              }
            };

            processStream();
          })
          .catch(reject);
      });
    },
    onSuccess: (data: any) => {
      const totalLoaded = data.totalBookings || data.totalLoaded || data.total || 0;
      
      // Запускаем refetch и устанавливаем флаг для ожидания получения данных
      // useEffect отследит когда данные получены и очистит стриминг
      queryClient.refetchQueries({ 
        queryKey: lightQueryKey,
        type: 'active'
      });
      setPendingStreamingClear(true);
      
      toast({
        title: "Загрузка завершена",
        description: `Загружено ${totalLoaded} записей`,
      });
    },
    onError: (error: Error) => {
      setIsStreaming(false);
      setStreamingBookings([]);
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

  const getStatus = (booking: BookingRecord): ConfirmationStatus => {
    return getBookingStatus(booking) as ConfirmationStatus;
  };

  const stats = {
    total: bookings.length,
    waiting: bookings.filter(b => getStatus(b) === 'waiting').length,
    confirmed: bookings.filter(b => getStatus(b) === 'confirmed').length,
    attended: bookings.filter(b => getStatus(b) === 'attended').length,
    noShow: bookings.filter(b => getStatus(b) === 'no-show').length,
  };

  const confirmedTotal = stats.confirmed + stats.attended;
  const confirmationRate = stats.total > 0 ? Math.round((confirmedTotal / stats.total) * 100) : 0;

  const handleDateRangeChange = (range: DateRange, preset?: DatePreset) => {
    setDateRange(range);
    setSelectedPreset(preset || "custom");
  };

  // Filter bookings by YClients status
  // Waiting: status === 'waiting', no active transfer/cancel response
  // Trust YClients status as source of truth - if status is 'waiting', show in waiting list
  // Even if booking was locally confirmed before, if it's now 'waiting' in YClients, show it
  const waitingBookings = bookings.filter(b => {
    const status = getStatus(b);
    const clientResponse = clientResponsesMap[b.id];
    // Exclude transfer/cancel responses as they are shown in separate sections
    const hasActiveTransferOrCancel = clientResponse === 'transfer' || clientResponse === 'cancel';
    return status === 'waiting' && !hasActiveTransferOrCancel;
  });

  const sortedBookings = [...waitingBookings].sort((a, b) => {
    return a.datetime - b.datetime;
  });
  
  // Во время стриминга показываем стримящиеся записи (все, не только waiting)
  // После завершения показываем обычные отфильтрованные записи
  const displayBookings = useMemo(() => {
    let result: BookingRecord[];
    if (isStreaming && streamingBookings.length > 0) {
      // Во время стриминга показываем все записи отсортированные по времени, исключая сервисные
      result = [...streamingBookings]
        .filter(b => !isServiceBooking(b))
        .sort((a, b) => a.datetime - b.datetime);
    } else {
      result = sortedBookings;
    }
    
    // Фильтр: показывать только тех, кому ещё не отправляли SMS сегодня
    if (showOnlyWithoutSms) {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      result = result.filter(b => {
        const smsStatus = smsStatusMap[b.id];
        if (!smsStatus) return true; // SMS не отправляли
        const sentAt = new Date(smsStatus.sentAt);
        return sentAt < today; // SMS отправляли, но не сегодня
      });
    }
    
    return result;
  }, [isStreaming, streamingBookings, sortedBookings, showOnlyWithoutSms, smsStatusMap]);

  // Подсчёт кандидатов для напоминаний (после определения displayBookings)
  // Кандидаты: статус waiting, SMS отправлена, клиент НЕ ответил (нет в clientResponsesMap)
  useEffect(() => {
    if (!displayBookings) return; // Guard для защиты от undefined
    const count = displayBookings.filter(b => {
      const status = getBookingStatus(b);
      if (status !== 'waiting') return false;
      const phone = b.client?.phone || b.clients?.[0]?.phone;
      if (!phone) return false;
      const smsStatus = smsStatusMap[b.id];
      if (!smsStatus || smsStatus.status !== 'sent') return false;
      // Исключаем клиентов, которые уже ответили
      const clientResponse = clientResponsesMap[b.id];
      if (clientResponse) return false; // Уже получили ответ
      return true;
    }).length;
    setReminderCandidatesCount(count);
  }, [displayBookings, smsStatusMap, clientResponsesMap]);

  const handleConfirmBooking = (booking: BookingRecord, e: React.MouseEvent) => {
    e.stopPropagation();
    confirmBookingMutation.mutate({
      bookingId: booking.id,
      companyId: booking.company_id,
    });
  };

  // Get waiting bookings with phone numbers for bulk SMS
  const waitingBookingsWithPhone = sortedBookings.filter(b => {
    const clientPhone = b.client?.phone || b.clients?.[0]?.phone;
    return clientPhone && getStatus(b) === 'waiting';
  });

  const handleOpenBulkSmsDialog = () => {
    if (waitingBookingsWithPhone.length === 0) {
      toast({
        title: "Нет записей для отправки",
        description: "Нет записей со статусом 'Ожидает' с телефонами",
        variant: "destructive",
      });
      return;
    }
    setBulkSmsMessage("");
    setBulkSmsDialogOpen(true);
  };

  const handleSendBulkSms = () => {
    if (!bulkSmsMessage.trim() || waitingBookingsWithPhone.length === 0) return;
    
    const bookingsData = waitingBookingsWithPhone.map(b => ({
      bookingId: b.id,
      companyId: b.company_id,
      phone: b.client?.phone || b.clients?.[0]?.phone || "",
      clientId: b.client?.id || b.clients?.[0]?.id,
      clientName: b.client?.name || b.clients?.[0]?.name,
    }));

    const actionMappings = bulkEnableAutoActions ? {
      "1": "confirm",
      "2": "transfer", 
      "3": "cancel"
    } : undefined;

    sendBulkSmsMutation.mutate({
      bookings: bookingsData,
      message: bulkSmsMessage.trim(),
      actionMappings,
    });
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-semibold mb-2">Подтверждение</h1>
        <p className="text-muted-foreground">
          Отслеживание статусов подтверждения записей клиентов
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

        {/* HIDDEN: Bulk SMS button - preserved for future use */}
        {false && (
          <Button
            onClick={handleOpenBulkSmsDialog}
            disabled={waitingBookingsWithPhone.length === 0 || sendBulkSmsMutation.isPending}
            variant="outline"
            data-testid="button-send-all-sms"
          >
            <Users className="mr-2 h-4 w-4" />
            Отправить всем ({waitingBookingsWithPhone.length})
          </Button>
        )}

        <Button
          variant={showOnlyWithoutSms ? "default" : "outline"}
          onClick={() => setShowOnlyWithoutSms(!showOnlyWithoutSms)}
          data-testid="button-filter-no-sms"
        >
          <MessageCircle className="mr-2 h-4 w-4" />
          {showOnlyWithoutSms ? "Без SMS" : "Все записи"}
        </Button>

        <Button
          onClick={startAutopilot}
          disabled={autopilotActive || reminderActive || displayBookings.length === 0}
          variant="default"
          data-testid="button-autopilot-start"
        >
          <Send className="mr-2 h-4 w-4" />
          Автопилот ({displayBookings.filter(b => b.client?.phone || b.clients?.[0]?.phone).length})
        </Button>

        <Button
          onClick={() => startReminderWithBookings(displayBookings)}
          disabled={autopilotActive || reminderActive || reminderCandidatesCount === 0}
          variant="outline"
          data-testid="button-reminder-start"
          title="Повторная отправка тем, кто не ответил на первое SMS"
        >
          <RefreshCw className="mr-2 h-4 w-4" />
          Напомнить ({reminderCandidatesCount})
        </Button>

        <Badge variant="secondary" className="text-sm" data-testid="badge-total-records">
          Записей: {displayBookings.length}{showOnlyWithoutSms ? ` (из ${stats.total})` : ''}
        </Badge>
      </div>

      {/* Панель автопилота */}
      {(autopilotActive || autopilotStatus === 'completed' || autopilotStatus === 'stopped') && (
        <Card className={cn(
          "border-2",
          autopilotStatus === 'sending' && "border-blue-500 bg-blue-50 dark:bg-blue-950/30",
          autopilotStatus === 'waiting' && "border-yellow-500 bg-yellow-50 dark:bg-yellow-950/30",
          autopilotStatus === 'completed' && "border-green-500 bg-green-50 dark:bg-green-950/30",
          autopilotStatus === 'stopped' && "border-red-500 bg-red-50 dark:bg-red-950/30"
        )} data-testid="card-autopilot">
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-3">
                {autopilotStatus === 'sending' && (
                  <RefreshCw className="h-5 w-5 animate-spin text-blue-600" />
                )}
                {autopilotStatus === 'waiting' && (
                  <Clock className="h-5 w-5 text-yellow-600" />
                )}
                {autopilotStatus === 'completed' && (
                  <CheckCircle2 className="h-5 w-5 text-green-600" />
                )}
                {autopilotStatus === 'stopped' && (
                  <XCircle className="h-5 w-5 text-red-600" />
                )}
                <div>
                  <span className="font-semibold">
                    {autopilotStatus === 'sending' && 'Отправка SMS...'}
                    {autopilotStatus === 'waiting' && `Ожидание ${autopilotCountdown} сек`}
                    {autopilotStatus === 'completed' && 'Автопилот завершён'}
                    {autopilotStatus === 'stopped' && 'Автопилот остановлен'}
                  </span>
                  <span className="text-sm text-muted-foreground ml-2">
                    {autopilotCurrentIndex + 1} из {autopilotQueue.length}
                  </span>
                </div>
              </div>
              
              {autopilotActive && (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={stopAutopilot}
                  data-testid="button-autopilot-stop"
                >
                  <Ban className="mr-2 h-4 w-4" />
                  Остановить
                </Button>
              )}
              
              {!autopilotActive && (autopilotStatus === 'completed' || autopilotStatus === 'stopped') && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setAutopilotStatus('idle')}
                  data-testid="button-autopilot-close"
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
            
            <Progress 
              value={(autopilotCurrentIndex + 1) / autopilotQueue.length * 100} 
              className="h-2 mb-3"
            />
            
            {autopilotLastResult && (
              <div className={cn(
                "text-sm p-2 rounded",
                autopilotLastResult.success ? "bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400" : "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400"
              )}>
                {autopilotLastResult.success 
                  ? `SMS отправлена: ${autopilotLastResult.name}`
                  : `Ошибка для ${autopilotLastResult.name}: ${autopilotLastResult.error}`
                }
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Панель напоминаний */}
      {(reminderActive || reminderStatus === 'completed' || reminderStatus === 'stopped') && (
        <Card className={cn(
          "border-2",
          reminderStatus === 'sending' && "border-purple-500 bg-purple-50 dark:bg-purple-950/30",
          reminderStatus === 'waiting' && "border-orange-500 bg-orange-50 dark:bg-orange-950/30",
          reminderStatus === 'completed' && "border-green-500 bg-green-50 dark:bg-green-950/30",
          reminderStatus === 'stopped' && "border-red-500 bg-red-50 dark:bg-red-950/30"
        )} data-testid="card-reminder">
          <CardContent className="p-4">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-3">
                {reminderStatus === 'sending' && (
                  <RefreshCw className="h-5 w-5 animate-spin text-purple-600" />
                )}
                {reminderStatus === 'waiting' && (
                  <Clock className="h-5 w-5 text-orange-600" />
                )}
                {reminderStatus === 'completed' && (
                  <CheckCircle2 className="h-5 w-5 text-green-600" />
                )}
                {reminderStatus === 'stopped' && (
                  <XCircle className="h-5 w-5 text-red-600" />
                )}
                <div>
                  <span className="font-semibold">
                    {reminderStatus === 'sending' && 'Отправка напоминания...'}
                    {reminderStatus === 'waiting' && `Ожидание ${reminderCountdown} сек`}
                    {reminderStatus === 'completed' && 'Напоминания завершены'}
                    {reminderStatus === 'stopped' && 'Напоминания остановлены'}
                  </span>
                  <span className="text-sm text-muted-foreground ml-2">
                    {reminderCurrentIndex + 1} из {reminderQueue.length}
                  </span>
                </div>
              </div>
              
              {reminderActive && (
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={stopReminder}
                  data-testid="button-reminder-stop"
                >
                  <Ban className="mr-2 h-4 w-4" />
                  Остановить
                </Button>
              )}
              
              {!reminderActive && (reminderStatus === 'completed' || reminderStatus === 'stopped') && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setReminderStatus('idle')}
                  data-testid="button-reminder-close"
                >
                  <X className="h-4 w-4" />
                </Button>
              )}
            </div>
            
            <Progress 
              value={(reminderCurrentIndex + 1) / reminderQueue.length * 100} 
              className="h-2 mb-3"
            />
            
            {reminderLastResult && (
              <div className={cn(
                "text-sm p-2 rounded",
                reminderLastResult.success ? "bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400" : "bg-red-100 dark:bg-red-900/30 text-red-700 dark:text-red-400"
              )}>
                {reminderLastResult.success 
                  ? `Напоминание отправлено: ${reminderLastResult.name}`
                  : `Ошибка для ${reminderLastResult.name}: ${reminderLastResult.error}`
                }
              </div>
            )}
          </CardContent>
        </Card>
      )}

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

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-5">
        <Card className="shadow-md" data-testid="card-stat-total">
          <CardContent className="p-6">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 dark:bg-primary/20">
                <Calendar className="h-6 w-6 text-primary" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground font-medium">Всего записей</p>
                <p className="text-3xl font-bold text-foreground">{stats.total}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-md" data-testid="card-stat-waiting">
          <CardContent className="p-6">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-yellow-100 dark:bg-yellow-500/20">
                <AlertCircle className="h-6 w-6 text-yellow-600 dark:text-yellow-400" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground font-medium">Ожидают</p>
                <p className="text-3xl font-bold text-yellow-600 dark:text-yellow-400">{stats.waiting}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-md" data-testid="card-stat-confirmed">
          <CardContent className="p-6">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-green-100 dark:bg-green-500/20">
                <CheckCircle2 className="h-6 w-6 text-green-600 dark:text-green-400" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground font-medium">Подтверждено</p>
                <p className="text-3xl font-bold text-green-600 dark:text-green-400">{confirmedTotal}</p>
                <p className="text-xs text-muted-foreground">
                  {stats.confirmed} подтв. + {stats.attended} пришли
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-md" data-testid="card-stat-noshow">
          <CardContent className="p-6">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-red-100 dark:bg-red-500/20">
                <XCircle className="h-6 w-6 text-red-600 dark:text-red-400" />
              </div>
              <div>
                <p className="text-sm text-muted-foreground font-medium">Не пришли</p>
                <p className="text-3xl font-bold text-red-600 dark:text-red-400">{stats.noShow}</p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="shadow-md" data-testid="card-stat-rate">
          <CardContent className="p-6">
            <div className="flex items-center gap-4">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/10 dark:bg-primary/20">
                <ThumbsUp className="h-6 w-6 text-primary" />
              </div>
              <div className="flex-1">
                <p className="text-sm text-muted-foreground font-medium">Конверсия</p>
                <p className="text-3xl font-bold text-foreground">{confirmationRate}%</p>
                <div className="mt-2 h-2 w-full rounded-full bg-muted overflow-hidden">
                  <div 
                    className="h-full bg-gradient-to-r from-primary to-green-500 transition-all duration-500"
                    style={{ width: `${Math.min(confirmationRate, 100)}%` }}
                  />
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {isLoading ? (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {[...Array(6)].map((_, i) => (
            <Card key={i} className="animate-pulse">
              <CardContent className="p-4">
                <div className="h-4 bg-muted rounded w-3/4 mb-2" />
                <div className="h-3 bg-muted rounded w-1/2 mb-2" />
                <div className="h-3 bg-muted rounded w-1/3" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : displayBookings.length === 0 && !isStreaming ? (
        <Card>
          <CardContent className="p-8 text-center">
            <Calendar className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <h3 className="text-lg font-medium mb-2">Записей не найдено</h3>
            <p className="text-muted-foreground">
              За выбранный период записей нет. Нажмите "Загрузить с API" чтобы получить данные.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          {/* Показываем индикатор стриминга */}
          {isStreaming && (
            <Card className="border-primary/50 bg-primary/5 animate-pulse">
              <CardContent className="p-4 flex items-center justify-center gap-2">
                <RefreshCw className="h-4 w-4 animate-spin text-primary" />
                <span className="text-sm text-primary font-medium">
                  Загружено: {streamingBookings.length} записей...
                </span>
              </CardContent>
            </Card>
          )}
          {displayBookings.map((booking, index) => {
            const status = getStatus(booking);
            const statusInfo = getStatusBadgeVariant(status);
            const StatusIcon = statusInfo.icon;
            const clientName = booking.client?.name || booking.clients?.[0]?.name || "Клиент не указан";
            const clientPhone = booking.client?.phone || booking.clients?.[0]?.phone || "";
            const timezoneOffset = getTimezoneOffset(booking.company_id);
            const branchName = companyMap.get(booking.company_id) || `Филиал ${booking.company_id}`;
            const serviceName = booking.services?.[0]?.title || "Услуга не указана";

            return (
              <Card
                key={booking.id}
                className={cn(
                  "cursor-pointer transition-all hover:shadow-md border-2",
                  getConfirmationColor(status),
                  isStreaming && "animate-in fade-in-0 slide-in-from-bottom-2 duration-300"
                )}
                style={isStreaming ? { animationDelay: `${Math.min(index * 20, 500)}ms` } : undefined}
                onClick={() => setSelectedBooking(booking)}
                data-testid={`card-booking-${booking.id}`}
              >
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-2 mb-3">
                    <Badge className={cn("border", statusInfo.className)} data-testid={`badge-status-${booking.id}`}>
                      <StatusIcon className="h-3 w-3 mr-1" />
                      {statusInfo.label}
                    </Badge>
                    <div className="flex items-center gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6"
                        onClick={(e) => {
                          e.stopPropagation();
                          const bookingDate = new Date(booking.datetime * 1000);
                          const dateStr = `${bookingDate.getUTCFullYear()}-${String(bookingDate.getUTCMonth() + 1).padStart(2, '0')}-${String(bookingDate.getUTCDate()).padStart(2, '0')}`;
                          window.open(`https://yclients.com/timetable/${booking.company_id}#main_date=${dateStr}&open_modal_by_record_id=${booking.id}`, '_blank');
                        }}
                        data-testid={`button-open-yclients-${booking.id}`}
                        title="Открыть в YClients"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <User className="h-4 w-4 text-muted-foreground shrink-0" />
                      <span className="font-medium truncate" data-testid={`text-client-name-${booking.id}`}>
                        {clientName}
                      </span>
                    </div>

                    {clientPhone && (
                      <div className="flex items-center gap-2">
                        <Phone className="h-4 w-4 text-muted-foreground shrink-0" />
                        <span className="text-sm font-mono text-muted-foreground" data-testid={`text-client-phone-${booking.id}`}>
                          {maskPhone(clientPhone)}
                        </span>
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      <Clock className="h-4 w-4 text-muted-foreground shrink-0" />
                      <span className="text-sm text-muted-foreground">
                        {formatBookingTime(booking.datetime, timezoneOffset)}
                      </span>
                      <span className="text-xs text-muted-foreground">
                        {formatBookingDate(booking.datetime, timezoneOffset)}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <MapPin className="h-4 w-4 text-muted-foreground shrink-0" />
                      <span className="text-sm text-muted-foreground truncate" data-testid={`text-branch-${booking.id}`}>
                        {branchName}
                      </span>
                    </div>

                    <p className="text-xs text-muted-foreground truncate pt-1 border-t">
                      {serviceName}
                    </p>

                    {status === 'waiting' && clientPhone && (() => {
                      const smsStatus = smsStatusMap[booking.id];
                      const sentAt = smsStatus ? new Date(smsStatus.sentAt) : null;
                      const timeSinceSent = sentAt ? Date.now() - sentAt.getTime() : Infinity;
                      const clientResponse = clientResponsesMap[booking.id];
                      // If client already responded to previous SMS, allow immediate resend
                      // Otherwise apply 2-hour cooldown
                      const canResend = clientResponse ? true : (timeSinceSent >= SMS_COOLDOWN_MS);
                      const isSending = (sendSmsMutation.isPending && smsBooking?.id === booking.id) || 
                                       (isSendingQuickSms && pendingSmsBooking?.id === booking.id);

                      if (sentAt && !canResend) {
                        // Show time since sent with disabled state (only if client hasn't responded)
                        return (
                          <div className="flex gap-2 mt-2 w-full">
                            <Button
                              size="sm"
                              variant="outline"
                              className="flex-1 bg-muted/50"
                              disabled
                              data-testid={`button-sms-sent-${booking.id}`}
                            >
                              {isSending ? (
                                <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                              ) : (
                                <MessageSquare className="h-4 w-4 mr-2" />
                              )}
                              Отправлено {formatShortTimeAgo(sentAt)}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={(e) => {
                                e.stopPropagation();
                                openClientChat(clientPhone, clientName);
                              }}
                              data-testid={`button-chat-${booking.id}`}
                            >
                              <MessageCircle className="h-4 w-4" />
                            </Button>
                          </div>
                        );
                      }

                      return (
                        <div className="flex gap-2 mt-2 w-full">
                          <Button
                            size="sm"
                            variant="outline"
                            className="flex-1"
                            onClick={(e) => handleOpenSmsDialog(booking, e)}
                            disabled={isSending}
                            data-testid={`button-send-sms-${booking.id}`}
                          >
                            {isSending ? (
                              <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                            ) : (
                              <MessageSquare className="h-4 w-4 mr-2" />
                            )}
                            {sentAt ? 'Повторить' : 'Подтверждение SMS'}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={(e) => {
                              e.stopPropagation();
                              openClientChat(clientPhone, clientName);
                            }}
                            data-testid={`button-chat-${booking.id}`}
                          >
                            <MessageCircle className="h-4 w-4" />
                          </Button>
                        </div>
                      );
                    })()}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <BookingDetailDialog
        booking={selectedBooking}
        open={!!selectedBooking}
        onOpenChange={(open) => !open && setSelectedBooking(null)}
        timezoneOffset={selectedBooking ? getTimezoneOffset(selectedBooking.company_id) : 3}
      />

      <Dialog open={smsDialogOpen} onOpenChange={setSmsDialogOpen}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MessageSquare className="h-5 w-5" />
              Подтверждение SMS
            </DialogTitle>
          </DialogHeader>
          
          {smsBooking && (
            <div className="space-y-4">
              <div className="flex items-center gap-2 p-3 bg-muted rounded-lg">
                <User className="h-4 w-4 text-muted-foreground" />
                <span className="font-medium">
                  {smsBooking.client?.name || smsBooking.clients?.[0]?.name || "Клиент"}
                </span>
                <span className="text-muted-foreground">•</span>
                <Phone className="h-4 w-4 text-muted-foreground" />
                <span className="font-mono text-sm">
                  {smsBooking.client?.phone || smsBooking.clients?.[0]?.phone}
                </span>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-medium">Шаблоны:</label>
                  {!showNewTemplate && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setShowNewTemplate(true)}
                      data-testid="button-add-template"
                    >
                      <Plus className="h-4 w-4 mr-1" />
                      Добавить
                    </Button>
                  )}
                </div>
                
                {showNewTemplate ? (
                  <div className="p-3 border rounded-lg space-y-3 bg-muted/50">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-medium">Новый шаблон</span>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-6 w-6"
                        onClick={() => {
                          setShowNewTemplate(false);
                          setNewTemplateName("");
                          setNewTemplateContent("");
                        }}
                      >
                        <X className="h-4 w-4" />
                      </Button>
                    </div>
                    <input
                      type="text"
                      placeholder="Название шаблона"
                      value={newTemplateName}
                      onChange={(e) => setNewTemplateName(e.target.value)}
                      className="w-full px-3 py-2 text-sm border rounded-md bg-background"
                      data-testid="input-template-name"
                    />
                    <Textarea
                      placeholder="Текст шаблона..."
                      value={newTemplateContent}
                      onChange={(e) => setNewTemplateContent(e.target.value)}
                      rows={2}
                      data-testid="textarea-template-content"
                    />
                    <Button
                      size="sm"
                      onClick={handleCreateTemplate}
                      disabled={!newTemplateName.trim() || !newTemplateContent.trim() || createTemplateMutation.isPending}
                      data-testid="button-save-template"
                    >
                      {createTemplateMutation.isPending ? "Сохранение..." : "Сохранить шаблон"}
                    </Button>
                  </div>
                ) : templates.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {templates.filter(t => t.isActive).map((template) => (
                      <Button
                        key={template.id}
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          if (smsBooking) {
                            setSmsMessage(substituteMacros(template.content, smsBooking));
                          } else {
                            setSmsMessage(template.content);
                          }
                        }}
                        data-testid={`button-template-${template.id}`}
                      >
                        {template.name}
                      </Button>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Нет шаблонов. Нажмите "Добавить" чтобы создать.
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Сообщение:</label>
                {isGeneratingMessage ? (
                  <div className="flex items-center justify-center p-8 border rounded-md bg-muted/30">
                    <div className="flex flex-col items-center gap-3">
                      <RefreshCw className="h-6 w-6 animate-spin text-primary" />
                      <span className="text-sm text-muted-foreground">
                        Генерация уникального сообщения...
                      </span>
                    </div>
                  </div>
                ) : generationError ? (
                  <div className="p-4 border border-destructive/50 rounded-md bg-destructive/10">
                    <div className="flex items-start gap-2">
                      <XCircle className="h-5 w-5 text-destructive shrink-0 mt-0.5" />
                      <div className="space-y-2">
                        <p className="text-sm text-destructive font-medium">
                          Ошибка генерации
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {generationError}
                        </p>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => smsBooking && handleOpenSmsDialog(smsBooking)}
                          data-testid="button-retry-generation"
                        >
                          <RefreshCw className="h-3 w-3 mr-1" />
                          Повторить
                        </Button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <Textarea
                      value={smsMessage}
                      onChange={(e) => setSmsMessage(e.target.value)}
                      placeholder="Введите текст сообщения..."
                      rows={4}
                      data-testid="textarea-sms-message"
                    />
                    <p className="text-xs text-muted-foreground">
                      {smsMessage.length} символов
                    </p>
                  </>
                )}
              </div>

              <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg border">
                <div className="space-y-0.5">
                  <label htmlFor="auto-actions" className="text-sm font-medium cursor-pointer">
                    Автоматические ответы
                  </label>
                  <p className="text-xs text-muted-foreground">
                    1 — подтвердить, 2 — отменить, 3 — перезвонить
                  </p>
                </div>
                <Switch
                  id="auto-actions"
                  checked={enableAutoActions}
                  onCheckedChange={setEnableAutoActions}
                  data-testid="switch-auto-actions"
                />
              </div>
            </div>
          )}

          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setSmsDialogOpen(false)}
              data-testid="button-cancel-sms"
            >
              Отмена
            </Button>
            <Button
              onClick={handleSendSms}
              disabled={!smsMessage.trim() || sendSmsMutation.isPending || isGeneratingMessage || !!generationError}
              data-testid="button-confirm-send-sms"
            >
              {sendSmsMutation.isPending ? (
                <>
                  <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  Отправка...
                </>
              ) : isGeneratingMessage ? (
                <>
                  <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  Генерация...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4 mr-2" />
                  Отправить
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* HIDDEN: Bulk SMS Dialog - preserved for future use */}
      {false && (
        <Dialog open={bulkSmsDialogOpen} onOpenChange={setBulkSmsDialogOpen}>
          <DialogContent className="sm:max-w-[600px]">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Users className="h-5 w-5" />
                Массовая отправка SMS ({waitingBookingsWithPhone.length} клиентов)
              </DialogTitle>
            </DialogHeader>
            
            <div className="space-y-4">
              <div className="max-h-[200px] overflow-y-auto border rounded-lg p-3 bg-muted/30">
                <p className="text-sm font-medium mb-2">Получатели:</p>
                <div className="flex flex-wrap gap-2">
                  {waitingBookingsWithPhone.map((booking) => {
                    const clientName = booking.client?.name || booking.clients?.[0]?.name || "Клиент";
                    const clientPhone = booking.client?.phone || booking.clients?.[0]?.phone || "";
                    return (
                      <Badge 
                        key={booking.id} 
                        variant="secondary" 
                        className="text-xs"
                        data-testid={`badge-bulk-recipient-${booking.id}`}
                      >
                        <User className="h-3 w-3 mr-1" />
                        {clientName} • {maskPhone(clientPhone)}
                      </Badge>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-medium">Шаблоны:</label>
                </div>
                
                {templates.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {templates.filter(t => t.isActive).map((template) => (
                      <Button
                        key={template.id}
                        size="sm"
                        variant="outline"
                        onClick={() => setBulkSmsMessage(template.content)}
                        data-testid={`button-bulk-template-${template.id}`}
                      >
                        {template.name}
                      </Button>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    Нет шаблонов. Создайте их на странице отдельной отправки SMS.
                  </p>
                )}
              </div>

              <div className="space-y-2">
                <label className="text-sm font-medium">Сообщение для всех:</label>
                <Textarea
                  value={bulkSmsMessage}
                  onChange={(e) => setBulkSmsMessage(e.target.value)}
                  placeholder="Введите текст сообщения..."
                  rows={4}
                  data-testid="textarea-bulk-sms-message"
                />
                <p className="text-xs text-muted-foreground">
                  {bulkSmsMessage.length} символов
                </p>
              </div>

              <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg border">
                <div className="space-y-0.5">
                  <label htmlFor="bulk-auto-actions" className="text-sm font-medium cursor-pointer">
                    Автоматические ответы
                  </label>
                  <p className="text-xs text-muted-foreground">
                    1 — подтвердить, 2 — отменить, 3 — перезвонить
                  </p>
                </div>
                <Switch
                  id="bulk-auto-actions"
                  checked={bulkEnableAutoActions}
                  onCheckedChange={setBulkEnableAutoActions}
                  data-testid="switch-bulk-auto-actions"
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setBulkSmsDialogOpen(false)}
                data-testid="button-cancel-bulk-sms"
              >
                Отмена
              </Button>
              <Button
                onClick={handleSendBulkSms}
                disabled={!bulkSmsMessage.trim() || sendBulkSmsMutation.isPending}
                data-testid="button-confirm-bulk-send-sms"
              >
                {sendBulkSmsMutation.isPending ? (
                  <>
                    <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                    Отправка...
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4 mr-2" />
                    Отправить всем ({waitingBookingsWithPhone.length})
                  </>
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}

      {/* SMS Confirmation Dialog */}
      <Dialog open={confirmSmsDialogOpen} onOpenChange={(open) => {
        setConfirmSmsDialogOpen(open);
        if (!open) setPendingSmsBooking(null);
      }}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MessageSquare className="h-5 w-5" />
              Подтверждение отправки
            </DialogTitle>
          </DialogHeader>
          
          {pendingSmsBooking && (
            <div className="space-y-4">
              <div className="p-3 bg-muted rounded-lg">
                <div className="flex items-center gap-2 mb-2">
                  <User className="h-4 w-4 text-muted-foreground" />
                  <span className="font-medium">
                    {pendingSmsBooking.client?.name || pendingSmsBooking.clients?.[0]?.name || "Клиент"}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Phone className="h-4 w-4 text-muted-foreground" />
                  <span className="font-mono text-sm">
                    {pendingSmsBooking.client?.phone || pendingSmsBooking.clients?.[0]?.phone}
                  </span>
                </div>
              </div>

              <p className="text-sm text-muted-foreground text-center">
                Отправить SMS с напоминанием этому клиенту?
              </p>
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setConfirmSmsDialogOpen(false);
                setPendingSmsBooking(null);
              }}
              data-testid="button-cancel-confirm-sms"
            >
              Отмена
            </Button>
            <Button
              onClick={handleConfirmAndSendSms}
              disabled={isSendingQuickSms || isLoadingTemplates}
              data-testid="button-proceed-send-sms"
            >
              {isSendingQuickSms ? (
                <>
                  <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  Отправка...
                </>
              ) : isLoadingTemplates ? (
                <>
                  <RefreshCw className="h-4 w-4 mr-2 animate-spin" />
                  Загрузка...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4 mr-2" />
                  Да, отправить
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Диалог чата с клиентом */}
      <Dialog open={chatDialogOpen} onOpenChange={(open) => {
        setChatDialogOpen(open);
        if (!open) {
          setChatMessage("");
        }
      }}>
        <DialogContent className="sm:max-w-[500px] max-h-[80vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <MessageCircle className="h-5 w-5" />
              Чат с {chatClientName}
            </DialogTitle>
            <DialogDescription>
              {maskPhone(chatPhone)}
            </DialogDescription>
          </DialogHeader>
          
          <div className="flex-1 overflow-y-auto min-h-[300px] max-h-[400px] space-y-3 p-2 border rounded-lg bg-muted/30">
            {isLoadingChatMessages ? (
              <div className="flex items-center justify-center h-full">
                <RefreshCw className="h-6 w-6 animate-spin text-muted-foreground" />
              </div>
            ) : chatMessages.length === 0 ? (
              <div className="flex items-center justify-center h-full text-muted-foreground">
                Нет сообщений
              </div>
            ) : (
              [...chatMessages].reverse().map((msg) => (
                <div
                  key={msg.id}
                  className={cn(
                    "flex flex-col max-w-[80%] p-3 rounded-lg",
                    msg.direction === 'outgoing' 
                      ? "ml-auto bg-primary text-primary-foreground" 
                      : "mr-auto bg-card border"
                  )}
                >
                  <p className="text-sm whitespace-pre-wrap break-words">{msg.message}</p>
                  <span className={cn(
                    "text-xs mt-1",
                    msg.direction === 'outgoing' 
                      ? "text-primary-foreground/70" 
                      : "text-muted-foreground"
                  )}>
                    {format(new Date(msg.createdAt), "dd.MM.yyyy HH:mm", { locale: ru })}
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="flex gap-2 pt-2">
            <Textarea
              placeholder="Введите сообщение..."
              value={chatMessage}
              onChange={(e) => setChatMessage(e.target.value)}
              className="min-h-[60px] resize-none"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  if (chatMessage.trim() && !sendChatMessageMutation.isPending) {
                    sendChatMessageMutation.mutate();
                  }
                }
              }}
              data-testid="input-chat-message"
            />
            <Button
              onClick={() => sendChatMessageMutation.mutate()}
              disabled={!chatMessage.trim() || sendChatMessageMutation.isPending}
              className="self-end"
              data-testid="button-send-chat-message"
            >
              {sendChatMessageMutation.isPending ? (
                <RefreshCw className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
