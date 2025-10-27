import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { FileQuestion } from "lucide-react";

export default function NotFound() {
  return (
    <div className="flex h-screen w-full items-center justify-center bg-background">
      <div className="flex flex-col items-center justify-center text-center px-4">
        <div className="flex h-32 w-32 items-center justify-center rounded-full bg-muted/50 mb-8">
          <FileQuestion className="h-16 w-16 text-muted-foreground" />
        </div>
        <h1 className="text-4xl font-bold mb-4">404</h1>
        <h2 className="text-2xl font-semibold mb-3">Страница не найдена</h2>
        <p className="text-muted-foreground max-w-md mb-8">
          К сожалению, запрашиваемая страница не существует или была удалена.
        </p>
        <Button asChild size="lg">
          <Link href="/">
            Вернуться на главную
          </Link>
        </Button>
      </div>
    </div>
  );
}
