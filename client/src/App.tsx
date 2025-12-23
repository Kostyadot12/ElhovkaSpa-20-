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
import Confirmations from "@/pages/confirmations";
import Successful from "@/pages/successful";
import Transfers from "@/pages/transfers";
import Cancellations from "@/pages/cancellations";
import Clients from "@/pages/clients";
import SmsMonitoring from "@/pages/sms-monitoring";
import SmsSettings from "@/pages/sms-settings";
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

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider defaultTheme="light">
        <TooltipProvider>
          <NotificationsWrapper>
            <AppLayout />
          </NotificationsWrapper>
          <Toaster />
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}
