import { useState } from "react";
import { Switch, Route } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar";
import { ThemeProvider } from "@/components/theme-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { AppSidebar } from "@/components/app-sidebar";
import { useNotifications, NotificationsProvider } from "@/hooks/use-notifications";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { LogIn } from "lucide-react";
import Confirmations from "@/pages/confirmations";
import Successful from "@/pages/successful";
import Transfers from "@/pages/transfers";
import Cancellations from "@/pages/cancellations";
import Clients from "@/pages/clients";
import SmsMonitoring from "@/pages/sms-monitoring";
import SmsSettings from "@/pages/sms-settings";
import Unikalizator from "@/pages/unikalizator";
import NotFound from "@/pages/not-found";

function Router() {
  return (
    <Switch>
      <Route path="/" component={Confirmations} />
      <Route path="/successful" component={Successful} />
      <Route path="/transfers" component={Transfers} />
      <Route path="/cancellations" component={Cancellations} />
      <Route path="/clients" component={Clients} />
      <Route path="/sms-monitoring" component={SmsMonitoring} />
      <Route path="/sms-settings" component={SmsSettings} />
      <Route path="/unikalizator" component={Unikalizator} />
      <Route component={NotFound} />
    </Switch>
  );
}

function AppLayout() {
  const style = {
    "--sidebar-width": "16rem",
    "--sidebar-width-icon": "3rem",
  };

  return (
    <SidebarProvider style={style as React.CSSProperties}>
      <div className="flex h-screen w-full">
        <AppSidebar />
        <div className="flex flex-col flex-1 min-w-0">
          <header className="flex items-center justify-between px-6 py-4 border-b shrink-0">
            <SidebarTrigger data-testid="button-sidebar-toggle" />
            <ThemeToggle />
          </header>
          <main className="flex-1 overflow-auto">
            <div className="p-8 max-w-7xl mx-auto">
              <Router />
            </div>
          </main>
        </div>
      </div>
    </SidebarProvider>
  );
}

function NotificationsWrapper({ children }: { children: React.ReactNode }) {
  const notifications = useNotifications();
  return (
    <NotificationsProvider value={notifications}>
      {children}
    </NotificationsProvider>
  );
}

function LoginModal({ open, onLogin }: { open: boolean; onLogin: () => void }) {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (login === "mltop123" && password === "mltop123") {
      setError("");
      onLogin();
    } else {
      setError("Неверный логин или пароль");
    }
  };

  return (
    <Dialog open={open}>
      <DialogContent className="sm:max-w-[400px]" hideCloseButton>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <LogIn className="h-5 w-5" />
            Вход в систему
          </DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="login">Логин</Label>
            <Input
              id="login"
              type="text"
              value={login}
              onChange={(e) => setLogin(e.target.value)}
              placeholder="Введите логин"
              data-testid="input-login"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">Пароль</Label>
            <Input
              id="password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Введите пароль"
              data-testid="input-password"
            />
          </div>
          {error && (
            <p className="text-sm text-destructive text-center" data-testid="text-login-error">
              {error}
            </p>
          )}
          <Button type="submit" className="w-full" data-testid="button-login">
            <LogIn className="h-4 w-4 mr-2" />
            Войти
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function App() {
  const [isLoggedIn, setIsLoggedIn] = useState(false);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider defaultTheme="light">
        <TooltipProvider>
          <LoginModal open={!isLoggedIn} onLogin={() => setIsLoggedIn(true)} />
          {isLoggedIn && (
            <NotificationsWrapper>
              <AppLayout />
            </NotificationsWrapper>
          )}
          <Toaster />
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
