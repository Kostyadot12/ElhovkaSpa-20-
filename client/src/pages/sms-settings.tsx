import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient, apiRequest } from "@/lib/queryClient";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { Copy, Plus, Pencil, Trash2, MessageSquare, Webhook, Wifi, WifiOff, Smartphone, ExternalLink, CheckCircle2, XCircle } from "lucide-react";
import type { SmsTemplate, SmsAutoReplyTemplate } from "@shared/schema";

const WEBHOOK_URL = "https://yclients-dashboard-kirillshavkunov.replit.app/api/sms/webhook";

const AVAILABLE_MACROS = [
  { name: "{client_name}", description: "Имя клиента" },
  { name: "{visit_date}", description: "Дата визита (20 декабря)" },
  { name: "{visit_time}", description: "Время визита (15:00)" },
  { name: "{service_title}", description: "Название услуги" },
  { name: "{service_price}", description: "Стоимость услуги (1500 ₽)" },
  { name: "{branch_name}", description: "Название филиала" },
  { name: "{branch_address}", description: "Адрес филиала" },
  { name: "{branch_phone}", description: "Телефон филиала" },
  { name: "{branch_city}", description: "Город филиала" },
];

export default function SmsSettings() {
  const { toast } = useToast();
  const [editingTemplate, setEditingTemplate] = useState<SmsTemplate | null>(null);
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState("");
  const [newTemplateContent, setNewTemplateContent] = useState("");

  const { data: companiesResponse } = useQuery<{
    success: boolean;
    data: Array<{ id: number; title: string; publicTitle?: string; shortTitle?: string; city: string; address?: string; phone?: string }>;
  }>({
    queryKey: ['/api/companies'],
    staleTime: 1000 * 60 * 10,
  });
  const companies = companiesResponse?.data || [];

  const { data: templatesResponse, isLoading: templatesLoading } = useQuery<{ success: boolean; data: SmsTemplate[] }>({
    queryKey: ['/api/sms/templates'],
  });
  const templates = templatesResponse?.data || [];

  const { data: autoRepliesResponse } = useQuery<{ success: boolean; data: SmsAutoReplyTemplate[] }>({
    queryKey: ['/api/sms/auto-replies'],
  });
  const autoReplies = autoRepliesResponse?.data || [];

  const { data: textbeeStatusResponse, isLoading: statusLoading } = useQuery<{ 
    success: boolean; 
    data: { 
      connected: boolean; 
      testMode: boolean; 
      deviceId?: string; 
      message: string;
    } 
  }>({
    queryKey: ['/api/sms/status'],
    staleTime: 1000 * 60 * 5,
  });
  const textbeeStatus = textbeeStatusResponse?.data;

  const createTemplateMutation = useMutation({
    mutationFn: async (data: { name: string; content: string }) => {
      const response = await apiRequest('POST', '/api/sms/templates', data);
      return response.json();
    },
    onSuccess: () => {
      toast({ title: "Шаблон создан" });
      setIsCreateDialogOpen(false);
      setNewTemplateName("");
      setNewTemplateContent("");
      queryClient.invalidateQueries({ queryKey: ['/api/sms/templates'] });
    },
    onError: (error: any) => {
      toast({ title: "Ошибка", description: error.message, variant: "destructive" });
    },
  });

  const updateTemplateMutation = useMutation({
    mutationFn: async (data: { id: number; name: string; content: string }) => {
      const response = await apiRequest('PUT', `/api/sms/templates/${data.id}`, { name: data.name, content: data.content });
      return response.json();
    },
    onSuccess: () => {
      toast({ title: "Шаблон обновлён" });
      setEditingTemplate(null);
      queryClient.invalidateQueries({ queryKey: ['/api/sms/templates'] });
    },
    onError: (error: any) => {
      toast({ title: "Ошибка", description: error.message, variant: "destructive" });
    },
  });

  const deleteTemplateMutation = useMutation({
    mutationFn: async (id: number) => {
      const response = await apiRequest('DELETE', `/api/sms/templates/${id}`);
      return response.json();
    },
    onSuccess: () => {
      toast({ title: "Шаблон удалён" });
      queryClient.invalidateQueries({ queryKey: ['/api/sms/templates'] });
    },
    onError: (error: any) => {
      toast({ title: "Ошибка", description: error.message, variant: "destructive" });
    },
  });

  const updateAutoReplyMutation = useMutation({
    mutationFn: async (data: { companyId: number; action: string; templateId: number | null }) => {
      const response = await apiRequest('POST', '/api/sms/auto-replies', data);
      return response.json();
    },
    onSuccess: () => {
      toast({ title: "Авто-ответ обновлён" });
      queryClient.invalidateQueries({ queryKey: ['/api/sms/auto-replies'] });
    },
    onError: (error: any) => {
      toast({ title: "Ошибка", description: error.message, variant: "destructive" });
    },
  });

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast({ title: "Скопировано", description: text });
  };

  const getAutoReplyTemplateId = (companyId: number, action: string): number | null => {
    const autoReply = autoReplies.find(ar => ar.companyId === companyId && ar.action === action);
    return autoReply?.templateId || null;
  };

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold" data-testid="text-page-title">Настройки SMS</h1>
        <p className="text-muted-foreground mt-2">Управление шаблонами и макросами для SMS-сообщений</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Webhook className="h-5 w-5" />
            Подключение TextBee
          </CardTitle>
          <CardDescription>
            Настройки подключения к SMS-шлюзу TextBee для отправки и получения сообщений
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-3 p-3 border rounded-lg" data-testid="status-textbee-connection">
            {statusLoading ? (
              <div className="text-muted-foreground" data-testid="status-textbee-loading">Проверка подключения...</div>
            ) : textbeeStatus?.connected ? (
              <>
                <CheckCircle2 className="h-5 w-5 text-green-500 shrink-0" />
                <div className="flex-1">
                  <div className="font-medium text-green-600">Подключено</div>
                  <div className="text-sm text-muted-foreground">SMS-шлюз работает</div>
                </div>
                <Badge variant="secondary" className="shrink-0">
                  <Wifi className="h-3 w-3 mr-1" />
                  Online
                </Badge>
              </>
            ) : (
              <>
                <XCircle className="h-5 w-5 text-destructive shrink-0" />
                <div className="flex-1">
                  <div className="font-medium text-destructive">Не подключено</div>
                  <div className="text-sm text-muted-foreground">
                    {textbeeStatus?.testMode ? "Тестовый режим - API ключи не настроены" : textbeeStatus?.message}
                  </div>
                </div>
                <Badge variant="outline" className="shrink-0">
                  <WifiOff className="h-3 w-3 mr-1" />
                  Offline
                </Badge>
              </>
            )}
          </div>
          
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Webhook className="h-4 w-4" />
                Webhook URL
              </Label>
              <div className="flex gap-2">
                <Input 
                  value={WEBHOOK_URL} 
                  readOnly 
                  className="font-mono text-xs"
                  data-testid="input-webhook-url"
                />
                <Button 
                  size="icon" 
                  variant="outline"
                  onClick={() => copyToClipboard(WEBHOOK_URL)}
                  data-testid="button-copy-webhook"
                >
                  <Copy className="h-4 w-4" />
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                Укажите этот URL в настройках TextBee для получения входящих SMS
              </p>
            </div>
            
            <div className="space-y-2">
              <Label className="flex items-center gap-2">
                <Smartphone className="h-4 w-4" />
                Device ID
              </Label>
              <div className="flex gap-2">
                <Input 
                  value={textbeeStatus?.deviceId || "Не настроено"} 
                  readOnly 
                  className="font-mono text-xs"
                  data-testid="input-device-id"
                />
                {textbeeStatus?.deviceId && (
                  <Button 
                    size="icon" 
                    variant="outline"
                    onClick={() => copyToClipboard(textbeeStatus.deviceId || "")}
                    data-testid="button-copy-device-id"
                  >
                    <Copy className="h-4 w-4" />
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                ID устройства из приложения TextBee (настраивается в Secrets)
              </p>
            </div>
          </div>
          
          <div className="flex items-center gap-2 pt-2">
            <Button 
              variant="outline" 
              size="sm"
              onClick={() => window.open('https://textbee.dev', '_blank')}
              data-testid="button-open-textbee"
            >
              <ExternalLink className="h-4 w-4 mr-2" />
              Открыть TextBee
            </Button>
            <span className="text-xs text-muted-foreground">
              API ключ и Device ID настраиваются через Secrets в панели Replit
            </span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Copy className="h-5 w-5" />
            Доступные макросы
          </CardTitle>
          <CardDescription>
            Используйте эти макросы в шаблонах для автоматической подстановки данных
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
            {AVAILABLE_MACROS.map((macro) => (
              <div
                key={macro.name}
                className="flex items-center justify-between p-3 border rounded-lg hover-elevate cursor-pointer"
                onClick={() => copyToClipboard(macro.name)}
                data-testid={`macro-${macro.name.replace(/[{}]/g, '')}`}
              >
                <div>
                  <code className="text-sm font-mono text-primary">{macro.name}</code>
                  <p className="text-xs text-muted-foreground mt-1">{macro.description}</p>
                </div>
                <Copy className="h-4 w-4 text-muted-foreground" />
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <MessageSquare className="h-5 w-5" />
                Шаблоны сообщений
              </CardTitle>
              <CardDescription>
                Создавайте и редактируйте шаблоны SMS-сообщений
              </CardDescription>
            </div>
            <Button onClick={() => setIsCreateDialogOpen(true)} data-testid="button-create-template">
              <Plus className="h-4 w-4 mr-2" />
              Создать шаблон
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {templatesLoading ? (
            <div className="text-center py-8 text-muted-foreground">Загрузка...</div>
          ) : templates.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              Нет шаблонов. Создайте первый шаблон для начала работы.
            </div>
          ) : (
            <div className="space-y-4">
              {templates.map((template) => (
                <div
                  key={template.id}
                  className="p-4 border rounded-lg"
                  data-testid={`template-card-${template.id}`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-2">
                        <h3 className="font-semibold">{template.name}</h3>
                        {template.isActive && (
                          <Badge variant="secondary" className="text-xs">Активен</Badge>
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground whitespace-pre-wrap break-words">
                        {template.content}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => setEditingTemplate(template)}
                        data-testid={`button-edit-template-${template.id}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        onClick={() => deleteTemplateMutation.mutate(template.id)}
                        disabled={deleteTemplateMutation.isPending}
                        data-testid={`button-delete-template-${template.id}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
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
          <CardTitle>Авто-ответы по филиалам</CardTitle>
          <CardDescription>
            Выберите шаблон, который будет отправляться клиенту автоматически при ответе "1" (подтверждение)
          </CardDescription>
        </CardHeader>
        <CardContent>
          {companies.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">Нет филиалов</div>
          ) : (
            <div className="space-y-4">
              {companies.map((company) => (
                <div
                  key={company.id}
                  className="flex items-center justify-between p-4 border rounded-lg gap-4"
                  data-testid={`auto-reply-row-${company.id}`}
                >
                  <div className="min-w-0">
                    <h4 className="font-medium">{company.shortTitle || company.publicTitle || company.title}</h4>
                    <p className="text-sm text-muted-foreground">{company.city}</p>
                  </div>
                  <Select
                    value={getAutoReplyTemplateId(company.id, 'confirm')?.toString() || "none"}
                    onValueChange={(value) => {
                      updateAutoReplyMutation.mutate({
                        companyId: company.id,
                        action: 'confirm',
                        templateId: value === "none" ? null : parseInt(value),
                      });
                    }}
                  >
                    <SelectTrigger className="w-[250px]" data-testid={`select-auto-reply-${company.id}`}>
                      <SelectValue placeholder="Выберите шаблон" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Без авто-ответа</SelectItem>
                      {templates.map((template) => (
                        <SelectItem key={template.id} value={template.id.toString()}>
                          {template.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Создать шаблон</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="template-name">Название</Label>
              <Input
                id="template-name"
                value={newTemplateName}
                onChange={(e) => setNewTemplateName(e.target.value)}
                placeholder="Например: Подтверждение записи"
                data-testid="input-template-name"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="template-content">Текст сообщения</Label>
              <Textarea
                id="template-content"
                value={newTemplateContent}
                onChange={(e) => setNewTemplateContent(e.target.value)}
                placeholder="Здравствуйте, {client_name}! Напоминаем о визите {visit_date} в {visit_time}."
                rows={5}
                data-testid="input-template-content"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsCreateDialogOpen(false)}>
              Отмена
            </Button>
            <Button
              onClick={() => createTemplateMutation.mutate({ name: newTemplateName, content: newTemplateContent })}
              disabled={!newTemplateName || !newTemplateContent || createTemplateMutation.isPending}
              data-testid="button-save-template"
            >
              Создать
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!editingTemplate} onOpenChange={(open) => !open && setEditingTemplate(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Редактировать шаблон</DialogTitle>
          </DialogHeader>
          {editingTemplate && (
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="edit-template-name">Название</Label>
                <Input
                  id="edit-template-name"
                  value={editingTemplate.name}
                  onChange={(e) => setEditingTemplate({ ...editingTemplate, name: e.target.value })}
                  data-testid="input-edit-template-name"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-template-content">Текст сообщения</Label>
                <Textarea
                  id="edit-template-content"
                  value={editingTemplate.content}
                  onChange={(e) => setEditingTemplate({ ...editingTemplate, content: e.target.value })}
                  rows={5}
                  data-testid="input-edit-template-content"
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingTemplate(null)}>
              Отмена
            </Button>
            <Button
              onClick={() => editingTemplate && updateTemplateMutation.mutate({
                id: editingTemplate.id,
                name: editingTemplate.name,
                content: editingTemplate.content,
              })}
              disabled={updateTemplateMutation.isPending}
              data-testid="button-update-template"
            >
              Сохранить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
