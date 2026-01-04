import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { FileText, Sparkles, User, Loader2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth";
import { apiRequest } from "@/lib/queryClient";
import SmsSettingsContent from "./sms-settings";
import UnikalizatorContent from "./unikalizator";

function ProfileContent() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const changePasswordMutation = useMutation({
    mutationFn: async () => {
      if (newPassword !== confirmPassword) {
        throw new Error("Пароли не совпадают");
      }
      if (newPassword.length < 6) {
        throw new Error("Пароль должен быть минимум 6 символов");
      }
      await apiRequest("POST", "/api/auth/change-password", {
        currentPassword,
        newPassword,
      });
    },
    onSuccess: () => {
      toast({ title: "Успешно", description: "Пароль изменён" });
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
    },
    onError: (error: Error) => {
      toast({ title: "Ошибка", description: error.message, variant: "destructive" });
    },
  });

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Информация об аккаунте</CardTitle>
          <CardDescription>Данные вашей учётной записи</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>Email</Label>
            <Input 
              value={user?.email || ""} 
              disabled 
              data-testid="input-profile-email"
            />
            <p className="text-xs text-muted-foreground">Email нельзя изменить</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Смена пароля</CardTitle>
          <CardDescription>Введите текущий пароль и новый пароль</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="current-password">Текущий пароль</Label>
            <Input
              id="current-password"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Введите текущий пароль"
              data-testid="input-current-password"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="new-password">Новый пароль</Label>
            <Input
              id="new-password"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Введите новый пароль"
              data-testid="input-new-password"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirm-password">Подтвердите пароль</Label>
            <Input
              id="confirm-password"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Повторите новый пароль"
              data-testid="input-confirm-password"
            />
          </div>
          <Button
            onClick={() => changePasswordMutation.mutate()}
            disabled={!currentPassword || !newPassword || !confirmPassword || changePasswordMutation.isPending}
            data-testid="button-change-password"
          >
            {changePasswordMutation.isPending && <Loader2 className="h-4 w-4 animate-spin mr-2" />}
            Изменить пароль
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

export default function Settings() {
  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Настройки</h1>
        <p className="text-muted-foreground">Управление профилем, SMS и AI уникализацией</p>
      </div>

      <Tabs defaultValue="profile" className="w-full">
        <TabsList className="mb-6">
          <TabsTrigger value="profile" className="gap-2" data-testid="tab-profile">
            <User className="h-4 w-4" />
            Профиль
          </TabsTrigger>
          <TabsTrigger value="sms" className="gap-2" data-testid="tab-sms-settings">
            <FileText className="h-4 w-4" />
            Настройки SMS
          </TabsTrigger>
          <TabsTrigger value="ai" className="gap-2" data-testid="tab-unikalizator">
            <Sparkles className="h-4 w-4" />
            Уникализатор
          </TabsTrigger>
        </TabsList>

        <TabsContent value="profile">
          <ProfileContent />
        </TabsContent>

        <TabsContent value="sms">
          <SmsSettingsContent />
        </TabsContent>

        <TabsContent value="ai">
          <UnikalizatorContent />
        </TabsContent>
      </Tabs>
    </div>
  );
}
