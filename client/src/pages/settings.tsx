import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { FileText, Sparkles } from "lucide-react";
import SmsSettingsContent from "./sms-settings";
import UnikalizatorContent from "./unikalizator";

export default function Settings() {
  return (
    <div className="p-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold">Настройки</h1>
        <p className="text-muted-foreground">Управление SMS шаблонами и AI уникализацией</p>
      </div>

      <Tabs defaultValue="sms" className="w-full">
        <TabsList className="mb-6">
          <TabsTrigger value="sms" className="gap-2" data-testid="tab-sms-settings">
            <FileText className="h-4 w-4" />
            Настройки SMS
          </TabsTrigger>
          <TabsTrigger value="ai" className="gap-2" data-testid="tab-unikalizator">
            <Sparkles className="h-4 w-4" />
            Уникализатор
          </TabsTrigger>
        </TabsList>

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
