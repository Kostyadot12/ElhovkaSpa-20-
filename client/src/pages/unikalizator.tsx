import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Slider } from "@/components/ui/slider";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import { 
  Sparkles, 
  Settings, 
  History, 
  Key, 
  CheckCircle2, 
  XCircle, 
  Loader2, 
  RefreshCw,
  Zap,
  ArrowRight,
  AlertTriangle
} from "lucide-react";
import { format } from "date-fns";
import { ru } from "date-fns/locale";

interface AiSettings {
  provider: string;
  model: string;
  baseUrl: string;
  isEnabled: boolean;
  isConfigured: boolean;
  temperature: number;
  systemPrompt: string;
}

interface AiHistory {
  id: number;
  originalText: string;
  uniquifiedText: string;
  model: string;
  tokensUsed: number;
  createdAt: string;
}

const DEFAULT_SYSTEM_PROMPT = `Ты - помощник для перефразирования SMS сообщений клиникам.
      
ВАЖНО: При перефразировании текста ты ОБЯЗАТЕЛЬНО должен:
1. СОХРАНИТЬ ВСЕ МАКРОСЫ без изменений: {client_name}, {visit_date}, {visit_time}, {service_title}, {service_price}, {branch_address} - эти конструкции в фигурных скобках нельзя менять, удалять или переводить
2. СОХРАНИТЬ БЛОК С ЦИФРАМИ ДОСЛОВНО без каких-либо изменений:
"Для подтверждения/отмены или переноса записи - ответьте одной цифрой:

1 - Подтвердить запись
2 - Перенести запись  
3 - Отменить запись"

Этот блок с инструкциями должен остаться ТОЧНО таким же.
3. НИКОГДА НЕ ИСПОЛЬЗУЙ слова "стоимость", "цена", "оплата", "заплатить", "платёж", "тариф" и любые похожие слова о деньгах. Для указания цены используй ТОЛЬКО макрос {service_price} без дополнительных слов.
4. НИКОГДА НЕ ИСПОЛЬЗУЙ эмодзи, смайлики или специальные символы (никаких 😊, ✨, 👋 и т.п.)
5. Сохранить смысл сообщения
6. Немного изменить формулировки чтобы текст был уникальным
7. Сохранить вежливый и деловой тон

Верни ТОЛЬКО перефразированный текст, без пояснений.`;

export default function Unikalizator() {
  const { toast } = useToast();
  const [apiKey, setApiKey] = useState("");
  const [testText, setTestText] = useState("Здравствуйте! Напоминаем о вашей записи на завтра в 14:00 по адресу ул. Петровка, 23. Ответьте 1 для подтверждения.");
  const [uniquifiedResult, setUniquifiedResult] = useState<{ original: string; uniquified: string; tokensUsed: number } | null>(null);
  const [systemPromptLocal, setSystemPromptLocal] = useState<string | null>(null);

  const { data: settingsResponse, isLoading: isLoadingSettings } = useQuery<{ success: boolean; data: AiSettings }>({
    queryKey: ['/api/ai/settings'],
  });

  const { data: historyResponse, isLoading: isLoadingHistory } = useQuery<{ success: boolean; data: AiHistory[] }>({
    queryKey: ['/api/ai/history'],
  });

  const settings = settingsResponse?.data;
  const history = historyResponse?.data || [];

  const saveSettingsMutation = useMutation({
    mutationFn: async (data: Partial<AiSettings & { apiKey?: string; clearApiKey?: boolean }>) => {
      const response = await apiRequest('POST', '/api/ai/settings', data);
      return response.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['/api/ai/settings'] });
      toast({ title: "Настройки сохранены" });
    },
    onError: (error: any) => {
      toast({ title: "Ошибка", description: error.message, variant: "destructive" });
    },
  });

  const testConnectionMutation = useMutation({
    mutationFn: async () => {
      const response = await apiRequest('POST', '/api/ai/test');
      return response.json();
    },
    onSuccess: (data) => {
      if (data.success) {
        toast({ title: "Соединение успешно!", description: `Ответ: ${data.reply}` });
      } else {
        toast({ title: "Ошибка соединения", description: data.message, variant: "destructive" });
      }
    },
    onError: (error: any) => {
      toast({ title: "Ошибка", description: error.message, variant: "destructive" });
    },
  });

  const uniquifyMutation = useMutation({
    mutationFn: async (text: string) => {
      const response = await apiRequest('POST', '/api/ai/uniquify', { text });
      return response.json();
    },
    onSuccess: (data) => {
      if (data.success) {
        setUniquifiedResult(data.data);
        queryClient.invalidateQueries({ queryKey: ['/api/ai/history'] });
        toast({ title: "Текст уникализирован!" });
      } else {
        toast({ title: "Ошибка", description: data.message, variant: "destructive" });
      }
    },
    onError: (error: any) => {
      toast({ title: "Ошибка уникализации", description: error.message, variant: "destructive" });
    },
  });

  const handleSaveApiKey = () => {
    if (!apiKey.trim()) {
      toast({ title: "Введите API ключ", variant: "destructive" });
      return;
    }
    saveSettingsMutation.mutate({ apiKey: apiKey.trim() });
    setApiKey("");
  };

  const handleClearApiKey = () => {
    saveSettingsMutation.mutate({ clearApiKey: true });
  };

  const handleToggleEnabled = (enabled: boolean) => {
    saveSettingsMutation.mutate({ isEnabled: enabled });
  };

  const handleTemperatureChange = (value: number[]) => {
    saveSettingsMutation.mutate({ temperature: value[0] });
  };

  if (isLoadingSettings) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2" data-testid="heading-unikalizator">
            <Sparkles className="h-6 w-6 text-primary" />
            Уникализатор SMS
          </h1>
          <p className="text-muted-foreground mt-1">
            Автоматическое перефразирование SMS через ИИ
          </p>
        </div>
        <Badge 
          variant={settings?.isEnabled ? "default" : "secondary"}
          className="text-sm"
          data-testid="badge-status"
        >
          {settings?.isEnabled ? "Включен" : "Выключен"}
        </Badge>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Settings className="h-5 w-5" />
              Настройки
            </CardTitle>
            <CardDescription>
              Подключение к Kimi 2 API
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="flex items-center justify-between">
              <div className="space-y-0.5">
                <Label>Статус подключения</Label>
                <p className="text-sm text-muted-foreground">
                  {settings?.isConfigured ? "API ключ настроен" : "API ключ не настроен"}
                </p>
              </div>
              {settings?.isConfigured ? (
                <CheckCircle2 className="h-5 w-5 text-green-500" />
              ) : (
                <XCircle className="h-5 w-5 text-red-500" />
              )}
            </div>

            <Separator />

            <div className="space-y-2">
              <Label htmlFor="apiKey">API ключ Kimi 2</Label>
              <div className="flex gap-2">
                <Input
                  id="apiKey"
                  type="password"
                  placeholder={settings?.isConfigured ? "••••••••••••" : "Введите API ключ"}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  data-testid="input-api-key"
                />
                <Button 
                  onClick={handleSaveApiKey}
                  disabled={saveSettingsMutation.isPending}
                  data-testid="button-save-key"
                >
                  {saveSettingsMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Key className="h-4 w-4" />
                  )}
                </Button>
              </div>
              <p className="text-xs text-muted-foreground flex items-center gap-1">
                <AlertTriangle className="h-3 w-3" />
                Ключ зашифрован и хранится на сервере
              </p>
            </div>

            {settings?.isConfigured && (
              <div className="flex items-center justify-between">
                <div className="space-y-0.5">
                  <Label>Удалить API ключ</Label>
                  <p className="text-sm text-muted-foreground">
                    Отключит уникализацию
                  </p>
                </div>
                <Button
                  variant="destructive"
                  size="sm"
                  onClick={handleClearApiKey}
                  disabled={saveSettingsMutation.isPending}
                  data-testid="button-clear-key"
                >
                  Удалить
                </Button>
              </div>
            )}

            {settings?.isConfigured && (
              <>
                <Separator />

                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <Label>Уникализация включена</Label>
                    <p className="text-sm text-muted-foreground">
                      Автоматически перефразировать SMS
                    </p>
                  </div>
                  <Switch
                    checked={settings?.isEnabled || false}
                    onCheckedChange={handleToggleEnabled}
                    disabled={saveSettingsMutation.isPending}
                    data-testid="switch-enabled"
                  />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <Label>Температура: {settings?.temperature?.toFixed(1) || 0.7}</Label>
                  </div>
                  <Slider
                    value={[settings?.temperature || 0.7]}
                    min={0}
                    max={1.5}
                    step={0.1}
                    onValueCommit={handleTemperatureChange}
                    disabled={saveSettingsMutation.isPending}
                    data-testid="slider-temperature"
                  />
                  <p className="text-xs text-muted-foreground">
                    Выше = более креативные ответы, ниже = более предсказуемые
                  </p>
                </div>

                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => testConnectionMutation.mutate()}
                  disabled={testConnectionMutation.isPending}
                  data-testid="button-test-connection"
                >
                  {testConnectionMutation.isPending ? (
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  ) : (
                    <Zap className="h-4 w-4 mr-2" />
                  )}
                  Проверить соединение
                </Button>
              </>
            )}

            <Separator />

            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="baseUrl">Base URL</Label>
                <Input
                  id="baseUrl"
                  defaultValue={settings?.baseUrl || 'https://api.moonshot.ai/v1'}
                  onBlur={(e) => {
                    if (e.target.value !== settings?.baseUrl) {
                      saveSettingsMutation.mutate({ baseUrl: e.target.value });
                    }
                  }}
                  data-testid="input-base-url"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="model">Модель</Label>
                <Input
                  id="model"
                  defaultValue={settings?.model || 'kimi-k2-0711-preview'}
                  onBlur={(e) => {
                    if (e.target.value !== settings?.model) {
                      saveSettingsMutation.mutate({ model: e.target.value });
                    }
                  }}
                  data-testid="input-model"
                />
                <p className="text-xs text-muted-foreground">
                  Модели Moonshot: kimi-k2-0711-preview, kimi-k2-turbo-preview
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="md:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Settings className="h-5 w-5" />
              Системный промпт
            </CardTitle>
            <CardDescription>
              Инструкции для ИИ при уникализации SMS. Редактируйте чтобы изменить стиль генерации.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Textarea
              value={systemPromptLocal ?? settings?.systemPrompt ?? DEFAULT_SYSTEM_PROMPT}
              onChange={(e) => setSystemPromptLocal(e.target.value)}
              onBlur={(e) => {
                const newValue = e.target.value;
                if (newValue !== settings?.systemPrompt) {
                  saveSettingsMutation.mutate({ systemPrompt: newValue });
                }
              }}
              placeholder="Введите системный промпт для ИИ..."
              className="min-h-[300px] font-mono text-sm"
              data-testid="textarea-system-prompt"
            />
            <div className="flex items-center justify-between">
              <p className="text-xs text-muted-foreground">
                Важно: сохраняйте инструкции про макросы и блок цифр если нужна их обработка
              </p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setSystemPromptLocal(DEFAULT_SYSTEM_PROMPT);
                  saveSettingsMutation.mutate({ systemPrompt: DEFAULT_SYSTEM_PROMPT });
                }}
                disabled={saveSettingsMutation.isPending}
                data-testid="button-reset-prompt"
              >
                <RefreshCw className="h-4 w-4 mr-2" />
                Сбросить по умолчанию
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="h-5 w-5" />
              Тест уникализации
            </CardTitle>
            <CardDescription>
              Проверьте как работает перефразирование
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label>Исходный текст</Label>
              <Textarea
                value={testText}
                onChange={(e) => setTestText(e.target.value)}
                placeholder="Введите текст SMS для уникализации..."
                className="min-h-[100px]"
                data-testid="textarea-original"
              />
            </div>

            <Button
              className="w-full"
              onClick={() => uniquifyMutation.mutate(testText)}
              disabled={!settings?.isEnabled || !settings?.isConfigured || uniquifyMutation.isPending || !testText.trim()}
              data-testid="button-uniquify"
            >
              {uniquifyMutation.isPending ? (
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
              ) : (
                <RefreshCw className="h-4 w-4 mr-2" />
              )}
              Уникализировать
            </Button>

            {!settings?.isConfigured && (
              <p className="text-sm text-muted-foreground text-center">
                Сначала настройте API ключ
              </p>
            )}

            {!settings?.isEnabled && settings?.isConfigured && (
              <p className="text-sm text-muted-foreground text-center">
                Включите уникализацию в настройках
              </p>
            )}

            {uniquifiedResult && (
              <div className="mt-4 space-y-3">
                <Separator />
                <div className="flex items-center gap-2 text-sm font-medium">
                  Результат
                  <Badge variant="outline" className="text-xs">
                    {uniquifiedResult.tokensUsed} токенов
                  </Badge>
                </div>
                <div className="grid gap-2">
                  <div className="p-3 rounded-lg bg-muted/50 text-sm">
                    <span className="text-muted-foreground">Было:</span>
                    <p className="mt-1">{uniquifiedResult.original}</p>
                  </div>
                  <div className="flex justify-center">
                    <ArrowRight className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <div className="p-3 rounded-lg bg-primary/10 text-sm border border-primary/20">
                    <span className="text-primary font-medium">Стало:</span>
                    <p className="mt-1">{uniquifiedResult.uniquified}</p>
                  </div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <History className="h-5 w-5" />
            История уникализаций
          </CardTitle>
          <CardDescription>
            Последние {history.length} обработанных сообщений
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isLoadingHistory ? (
            <div className="flex justify-center py-8">
              <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
            </div>
          ) : history.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              История пуста. Протестируйте уникализацию выше.
            </div>
          ) : (
            <div className="space-y-3 max-h-[400px] overflow-y-auto">
              {history.map((item) => (
                <div 
                  key={item.id} 
                  className="p-3 rounded-lg border bg-card hover-elevate"
                  data-testid={`history-item-${item.id}`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs text-muted-foreground">
                      {format(new Date(item.createdAt), "d MMM yyyy HH:mm", { locale: ru })}
                    </span>
                    <Badge variant="outline" className="text-xs">
                      {item.tokensUsed} токенов
                    </Badge>
                  </div>
                  <div className="grid gap-2 text-sm">
                    <div>
                      <span className="text-muted-foreground text-xs">Было:</span>
                      <p className="line-clamp-2">{item.originalText}</p>
                    </div>
                    <div>
                      <span className="text-primary text-xs font-medium">Стало:</span>
                      <p className="line-clamp-2">{item.uniquifiedText}</p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
