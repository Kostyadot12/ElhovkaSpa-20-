import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { LoadProgress } from "@/hooks/use-sales-loader";

interface LoadProgressCardProps {
  progress: LoadProgress;
  title?: string;
  testId?: string;
}

export function LoadProgressCard({ 
  progress, 
  title = "Загрузка данных с YClients API...",
  testId = "progress-load-data"
}: LoadProgressCardProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <Progress value={progress.percentage} data-testid={testId} />
        <div className="text-sm text-muted-foreground text-center space-y-1">
          {progress.currentCompany && (
            <div className="font-medium">
              Филиал: {progress.currentCompany} ({progress.companiesProcessed}/{progress.companiesTotal})
            </div>
          )}
          <div>
            Загружено {progress.loaded} из {progress.total} ({progress.percentage.toFixed(0)}%)
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
