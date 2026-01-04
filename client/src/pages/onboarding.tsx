import { useState, useEffect } from "react";
import { useLocation } from "wouter";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth";
import { Check, ArrowRight, ArrowLeft, Settings, MessageSquare, Loader2, LogOut } from "lucide-react";

interface StepProps {
  onNext: () => void;
  onBack?: () => void;
}

function YClientsStep({ onNext, onBack }: StepProps) {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const { toast } = useToast();

  const saveMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/auth/credentials/yclients", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ login, password }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to save");
      }
      return res.json();
    },
    onSuccess: (data) => {
      toast({ 
        title: "YClients подключен", 
        description: data.userName ? `Авторизован как ${data.userName}` : "Данные успешно сохранены" 
      });
      onNext();
    },
    onError: (error: Error) => {
      toast({ title: "Ошибка", description: error.message, variant: "destructive" });
    },
  });

  return (
    <Card className="w-full max-w-md mx-auto" data-testid="card-yclients-setup">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Settings className="h-5 w-5" />
          Подключение YClients
        </CardTitle>
        <CardDescription>
          Введите данные от вашего аккаунта YClients для подключения системы
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="login">Логин YClients</Label>
          <Input
            id="login"
            type="text"
            value={login}
            onChange={(e) => setLogin(e.target.value)}
            placeholder="Email или телефон"
            data-testid="input-yclients-login"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="password">Пароль</Label>
          <Input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Пароль от YClients"
            data-testid="input-yclients-password"
          />
        </div>
        <p className="text-xs text-muted-foreground">
          Мы используем ваши данные только для подключения к API YClients. Пароль хранится в зашифрованном виде.
        </p>
        <div className="flex gap-2 pt-4">
          {onBack && (
            <Button variant="outline" onClick={onBack} data-testid="button-back">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Назад
            </Button>
          )}
          <Button
            className="flex-1"
            onClick={() => saveMutation.mutate()}
            disabled={!login || !password || saveMutation.isPending}
            data-testid="button-save-yclients"
          >
            {saveMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin mr-2" />
            ) : null}
            Подключить YClients
            <ArrowRight className="h-4 w-4 ml-2" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function TextBeeStep({ onNext, onBack }: StepProps) {
  const [apiKey, setApiKey] = useState("");
  const [deviceId, setDeviceId] = useState("");
  const { toast } = useToast();

  const saveMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/auth/credentials/textbee", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ apiKey, deviceId }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to save");
      }
    },
    onSuccess: () => {
      toast({ title: "TextBee настроен", description: "SMS-шлюз подключен" });
      onNext();
    },
    onError: (error: Error) => {
      toast({ title: "Ошибка", description: error.message, variant: "destructive" });
    },
  });

  const handleSkip = () => {
    toast({ title: "Пропущено", description: "Вы можете настроить SMS позже" });
    onNext();
  };

  return (
    <Card className="w-full max-w-md mx-auto" data-testid="card-textbee-setup">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5" />
          Настройка SMS (TextBee)
        </CardTitle>
        <CardDescription>
          Введите данные для отправки SMS через TextBee. Можно пропустить и настроить позже.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="apiKey">API Key</Label>
          <Input
            id="apiKey"
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="API ключ от TextBee"
            data-testid="input-textbee-api-key"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="deviceId">Device ID</Label>
          <Input
            id="deviceId"
            type="text"
            value={deviceId}
            onChange={(e) => setDeviceId(e.target.value)}
            placeholder="ID устройства"
            data-testid="input-textbee-device-id"
          />
        </div>
        <div className="flex gap-2 pt-4">
          {onBack && (
            <Button variant="outline" onClick={onBack} data-testid="button-back">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Назад
            </Button>
          )}
          <Button variant="ghost" onClick={handleSkip} data-testid="button-skip">
            Пропустить
          </Button>
          <Button
            className="flex-1"
            onClick={() => saveMutation.mutate()}
            disabled={!apiKey || !deviceId || saveMutation.isPending}
            data-testid="button-save-textbee"
          >
            {saveMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin mr-2" />
            ) : null}
            Сохранить
            <ArrowRight className="h-4 w-4 ml-2" />
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function CompleteStep({ onBack }: { onBack?: () => void }) {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const { refetch } = useAuth();

  const completeMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/auth/complete-onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to complete");
      }
    },
    onSuccess: async () => {
      await refetch();
      toast({ title: "Готово!", description: "Настройка завершена" });
      setLocation("/");
    },
    onError: (error: Error) => {
      toast({ title: "Ошибка", description: error.message, variant: "destructive" });
    },
  });

  return (
    <Card className="w-full max-w-md mx-auto" data-testid="card-complete-setup">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Check className="h-5 w-5 text-green-600" />
          Настройка завершена
        </CardTitle>
        <CardDescription>
          Всё готово для начала работы! Вы можете изменить настройки в любое время.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex gap-2 pt-4">
          {onBack && (
            <Button variant="outline" onClick={onBack} data-testid="button-back">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Назад
            </Button>
          )}
          <Button
            className="flex-1"
            onClick={() => completeMutation.mutate()}
            disabled={completeMutation.isPending}
            data-testid="button-complete-onboarding"
          >
            {completeMutation.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin mr-2" />
            ) : null}
            Начать работу
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

export default function OnboardingPage() {
  const [step, setStep] = useState<number | null>(null);
  const { logout } = useAuth();

  // Check which credentials are already configured
  const { data: yclientsStatus, isLoading: yclientsLoading } = useQuery<{ hasCredentials: boolean }>({
    queryKey: ["/api/auth/credentials/yclients"],
  });
  
  const { data: textbeeStatus, isLoading: textbeeLoading } = useQuery<{ hasCredentials: boolean }>({
    queryKey: ["/api/auth/credentials/textbee"],
  });

  const isLoading = yclientsLoading || textbeeLoading;

  // Determine initial step based on configured credentials
  useEffect(() => {
    if (step !== null) return; // Already set
    if (isLoading) return; // Wait for data
    
    const hasYclients = yclientsStatus?.hasCredentials ?? false;
    const hasTextbee = textbeeStatus?.hasCredentials ?? false;
    
    if (hasYclients && hasTextbee) {
      setStep(2); // Go to complete step
    } else if (hasYclients) {
      setStep(1); // Go to TextBee step
    } else {
      setStep(0); // Start from beginning
    }
  }, [yclientsStatus, textbeeStatus, step, isLoading]);

  const steps = [
    { title: "YClients", component: YClientsStep },
    { title: "SMS", component: TextBeeStep },
    { title: "Готово", component: CompleteStep },
  ];

  // Show loading while determining step
  if (step === null) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const CurrentStep = steps[step].component;

  return (
    <div className="min-h-screen bg-background flex flex-col items-center justify-center p-4 relative">
      <Button
        variant="ghost"
        size="sm"
        onClick={logout}
        className="absolute top-4 right-4 text-muted-foreground hover:text-destructive"
        data-testid="button-logout-onboarding"
      >
        <LogOut className="h-4 w-4 mr-2" />
        Выйти
      </Button>
      
      <div className="mb-8 text-center">
        <h1 className="text-2xl font-bold" data-testid="text-onboarding-title">
          Настройка системы
        </h1>
        <p className="text-muted-foreground mt-2">Шаг {step + 1} из {steps.length}</p>
      </div>

      <div className="flex gap-2 mb-8">
        {steps.map((s, i) => (
          <div
            key={s.title}
            className={`h-2 w-16 rounded-full ${
              i <= step ? "bg-primary" : "bg-muted"
            }`}
          />
        ))}
      </div>

      <CurrentStep
        onNext={() => setStep(step + 1)}
        onBack={step > 0 ? () => setStep(step - 1) : undefined}
      />
    </div>
  );
}
