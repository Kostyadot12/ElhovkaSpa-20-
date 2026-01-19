import { Calendar, Settings, CheckCircle2, MessageSquare, ThumbsUp, ArrowRightLeft, Ban, Users, Moon, Sun, PanelLeftClose, BarChart3, LogOut } from "lucide-react";
import { useAuth } from "@/lib/auth";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarHeader,
  SidebarFooter,
  useSidebar,
} from "@/components/ui/sidebar";
import { useTheme } from "@/components/theme-provider";
import { Badge } from "@/components/ui/badge";
import { Link, useLocation } from "wouter";
import { useNotificationsContext } from "@/hooks/use-notifications";

const menuItems = [
  {
    title: "Подтверждение",
    url: "/",
    icon: CheckCircle2,
  },
  {
    title: "Успешно",
    url: "/successful",
    icon: ThumbsUp,
  },
  {
    title: "Переносы",
    url: "/transfers",
    icon: ArrowRightLeft,
  },
  {
    title: "Отмены",
    url: "/cancellations",
    icon: Ban,
  },
  {
    title: "Клиенты",
    url: "/clients",
    icon: Users,
  },
  {
    title: "Чаты",
    url: "/sms-monitoring",
    icon: MessageSquare,
  },
  {
    title: "Аналитика",
    url: "/analytics",
    icon: BarChart3,
  },
];

function SidebarTriggerButton() {
  const { toggleSidebar } = useSidebar();
  return (
    <button
      onClick={toggleSidebar}
      className="h-8 w-8 inline-flex items-center justify-center rounded-md hover-elevate"
      data-testid="button-sidebar-toggle"
    >
      <PanelLeftClose className="h-4 w-4" />
    </button>
  );
}

function ThemeToggleButton() {
  const { theme, setTheme } = useTheme();
  return (
    <button
      onClick={() => setTheme(theme === "light" ? "dark" : "light")}
      className="h-8 w-8 inline-flex items-center justify-center rounded-md hover-elevate"
      data-testid="button-theme-toggle"
    >
      {theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
    </button>
  );
}

function LogoutButton() {
  const { logout } = useAuth();
  return (
    <button
      onClick={logout}
      className="h-8 w-8 inline-flex items-center justify-center rounded-md hover-elevate text-muted-foreground hover:text-destructive"
      data-testid="button-logout"
      title="Выйти"
    >
      <LogOut className="h-4 w-4" />
    </button>
  );
}

export function AppSidebar() {
  const [location] = useLocation();
  const { cancellationsCount, transfersCount } = useNotificationsContext();

  const getBadgeCount = (url: string) => {
    if (url === "/transfers") return transfersCount;
    if (url === "/cancellations") return cancellationsCount;
    return 0;
  };

  return (
    <Sidebar>
      <SidebarHeader className="border-b border-sidebar-border p-6">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-primary/80 text-primary-foreground shadow-lg dark:glow-primary-sm">
            <Calendar className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-foreground dark:gradient-text">YClients AI</h2>
            <p className="text-xs text-muted-foreground">Dashboard 2026</p>
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupLabel>Навигация</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {menuItems.map((item) => {
                const badgeCount = getBadgeCount(item.url);
                return (
                  <SidebarMenuItem key={item.title}>
                    <SidebarMenuButton
                      asChild
                      isActive={location === item.url}
                      data-testid={`link-${item.title.toLowerCase().replace(/\s+/g, '-')}`}
                    >
                      <Link href={item.url}>
                        <item.icon className="h-4 w-4" />
                        <span className="flex-1">{item.title}</span>
                        {badgeCount > 0 && (
                          <Badge 
                            variant="destructive" 
                            className="ml-auto h-5 min-w-5 px-1.5 text-xs"
                            data-testid={`badge-${item.url.slice(1)}-count`}
                          >
                            {badgeCount}
                          </Badge>
                        )}
                      </Link>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="border-t border-sidebar-border p-2">
        <div className="flex items-center gap-1 px-2">
          <SidebarTriggerButton />
          <ThemeToggleButton />
          <SidebarMenuButton asChild className="flex-1" data-testid="link-settings">
            <Link href="/settings">
              <Settings className="h-4 w-4" />
              <span>Настройки</span>
            </Link>
          </SidebarMenuButton>
          <LogoutButton />
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
