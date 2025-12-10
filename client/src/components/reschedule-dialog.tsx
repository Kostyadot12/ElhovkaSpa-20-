import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { BookingRecord } from "@shared/schema";
import { CalendarClock, Loader2 } from "lucide-react";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";

interface RescheduleDialogProps {
  booking: BookingRecord | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
}

export function RescheduleDialog({ booking, open, onOpenChange, onSuccess }: RescheduleDialogProps) {
  const { toast } = useToast();
  const [selectedDate, setSelectedDate] = useState<Date | undefined>(undefined);
  const [selectedTime, setSelectedTime] = useState("10:00");

  useEffect(() => {
    if (open && booking) {
      const bookingDate = new Date(booking.datetime * 1000);
      setSelectedDate(bookingDate);
      setSelectedTime(format(bookingDate, "HH:mm"));
    }
  }, [open, booking]);

  const rescheduleMutation = useMutation({
    mutationFn: async () => {
      if (!booking || !selectedDate) throw new Error("Выберите дату");
      
      const [hours, minutes] = selectedTime.split(":").map(Number);
      const newDatetime = new Date(selectedDate);
      newDatetime.setHours(hours, minutes, 0, 0);
      
      const formattedDatetime = format(newDatetime, "yyyy-MM-dd HH:mm:ss");
      
      const response = await apiRequest("PUT", `/api/bookings/${booking.id}/reschedule`, {
        datetime: formattedDatetime,
        company_id: booking.company_id,
      });
      return response.json();
    },
    onSuccess: () => {
      toast({
        title: "Запись перенесена",
        description: `Новая дата: ${selectedDate ? format(selectedDate, "d MMMM yyyy", { locale: ru }) : ""} в ${selectedTime}`,
      });
      queryClient.invalidateQueries({ queryKey: ['/api/bookings'] });
      onSuccess?.();
    },
    onError: (error: Error) => {
      toast({
        title: "Ошибка переноса",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  if (!booking) return null;

  const currentDate = new Date(booking.datetime * 1000);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" data-testid="dialog-reschedule">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <CalendarClock className="h-5 w-5" />
            Перенос записи
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="text-sm text-muted-foreground">
            Текущая дата: <span className="font-medium text-foreground">
              {format(currentDate, "d MMMM yyyy, HH:mm", { locale: ru })}
            </span>
          </div>

          <div className="space-y-2">
            <Label>Новая дата</Label>
            <Calendar
              mode="single"
              selected={selectedDate}
              onSelect={setSelectedDate}
              locale={ru}
              className="rounded-md border"
              disabled={(date) => date < new Date(new Date().setHours(0, 0, 0, 0))}
              data-testid="calendar-reschedule"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="time">Время</Label>
            <Input
              id="time"
              type="time"
              value={selectedTime}
              onChange={(e) => setSelectedTime(e.target.value)}
              className="w-full"
              data-testid="input-reschedule-time"
            />
          </div>
        </div>

        <DialogFooter className="gap-2">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={rescheduleMutation.isPending}
            data-testid="button-cancel-reschedule"
          >
            Отмена
          </Button>
          <Button
            onClick={() => rescheduleMutation.mutate()}
            disabled={rescheduleMutation.isPending || !selectedDate}
            data-testid="button-confirm-reschedule"
          >
            {rescheduleMutation.isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin mr-2" />
                Перенос...
              </>
            ) : (
              "Перенести"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
