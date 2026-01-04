import { Switch, Route, Redirect } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { SidebarProvider } from "@/components/ui/sidebar";
import { ThemeProvider } from "@/components/theme-provider";
import { AppSidebar } from "@/components/app-sidebar";
import { useNotifications, NotificationsProvider } from "@/hooks/use-notifications";
import { AuthProvider, useAuth } from "@/lib/auth";
import Confirmations from "@/pages/confirmations";
import Successful from "@/pages/successful";
import Transfers from "@/pages/transfers";
import Cancellations from "@/pages/cancellations";
import Clients from "@/pages/clients";
import SmsMonitoring from "@/pages/sms-monitoring";
import Analytics from "@/pages/analytics";
import Settings from "@/pages/settings";
import LoginPage from "@/pages/login";
import RegisterPage from "@/pages/register";
import OnboardingPage from "@/pages/onboarding";
import NotFound from "@/pages/not-found";

function ProtectedRouter() {
  return (
    <Switch>
      <Route path="/" component={Confirmations} />
      <Route path="/successful" component={Successful} />
      <Route path="/transfers" component={Transfers} />
      <Route path="/cancellations" component={Cancellations} />
      <Route path="/clients" component={Clients} />
      <Route path="/sms-monitoring" component={SmsMonitoring} />
      <Route path="/analytics" component={Analytics} />
      <Route path="/settings" component={Settings} />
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
        <main className="flex-1 overflow-auto">
          <div className="p-6 max-w-7xl mx-auto">
            <ProtectedRouter />
          </div>
        </main>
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

function AuthenticatedApp() {
  const { isAuthenticated, isLoading, user } = useAuth();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-pulse text-muted-foreground">Загрузка...</div>
      </div>
    );
  }

  const needsOnboarding = isAuthenticated && user && !user.onboardingComplete;

  return (
    <Switch>
      <Route path="/login">
        {isAuthenticated ? <Redirect to="/" /> : <LoginPage />}
      </Route>
      <Route path="/register">
        {isAuthenticated ? <Redirect to="/onboarding" /> : <RegisterPage />}
      </Route>
      <Route path="/onboarding">
        {isAuthenticated ? <OnboardingPage /> : <Redirect to="/login" />}
      </Route>
      <Route>
        {!isAuthenticated ? (
          <Redirect to="/login" />
        ) : needsOnboarding ? (
          <Redirect to="/onboarding" />
        ) : (
          <NotificationsWrapper>
            <AppLayout />
          </NotificationsWrapper>
        )}
      </Route>
    </Switch>
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider defaultTheme="light">
        <TooltipProvider>
          <AuthProvider>
            <AuthenticatedApp />
          </AuthProvider>
          <Toaster />
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
