import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { BookingFilters } from "@shared/schema";
import { CalendarIcon, Filter, X } from "lucide-react";
import { format } from "date-fns";
import { ru } from "date-fns/locale";
import { cn } from "@/lib/utils";

interface BookingFiltersProps {
  filters: BookingFilters;
  onFiltersChange: (filters: BookingFilters) => void;
  staffList?: Array<{ id: number; name: string }>;
}

export function BookingFiltersComponent({ filters, onFiltersChange, staffList = [] }: BookingFiltersProps) {
  const [startDate, setStartDate] = useState<Date | undefined>(
    filters.startDate ? new Date(filters.startDate) : undefined
  );
  const [endDate, setEndDate] = useState<Date | undefined>(
    filters.endDate ? new Date(filters.endDate) : undefined
  );

  const handleStartDateChange = (date: Date | undefined) => {
    setStartDate(date);
    onFiltersChange({
      ...filters,
      startDate: date ? format(date, "yyyy-MM-dd") : undefined,
    });
  };

  const handleEndDateChange = (date: Date | undefined) => {
    setEndDate(date);
    onFiltersChange({
      ...filters,
      endDate: date ? format(date, "yyyy-MM-dd") : undefined,
    });
  };

  const handleStatusChange = (status: string) => {
    onFiltersChange({
      ...filters,
      status: status as BookingFilters["status"],
    });
  };

  const handleStaffChange = (staffId: string) => {
    onFiltersChange({
      ...filters,
      staffId: staffId === "all" ? undefined : parseInt(staffId),
    });
  };

  const handlePaymentTypeChange = (paymentType: string) => {
    onFiltersChange({
      ...filters,
      paymentType: paymentType as BookingFilters["paymentType"],
    });
  };

  const handleReset = () => {
    setStartDate(undefined);
    setEndDate(undefined);
    onFiltersChange({
      page: 1,
      count: 50,
    });
  };

  const hasActiveFilters = filters.startDate || filters.endDate || filters.staffId || (filters.status && filters.status !== 'all') || (filters.paymentType && filters.paymentType !== 'all');

  return (
    <Card className="overflow-visible">
      <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-4 space-y-0 pb-4">
        <div className="flex items-center gap-2">
          <Filter className="h-5 w-5 text-muted-foreground" />
          <CardTitle className="text-lg">Фильтры</CardTitle>
        </div>
        {hasActiveFilters && (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleReset}
            className="gap-2"
            data-testid="button-reset-filters"
          >
            <X className="h-4 w-4" />
            Сбросить
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="start-date">Дата начала</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  id="start-date"
                  variant="outline"
                  className={cn(
                    "w-full justify-start gap-2 font-normal",
                    !startDate && "text-muted-foreground"
                  )}
                  data-testid="button-start-date"
                >
                  <CalendarIcon className="h-4 w-4" />
                  {startDate ? format(startDate, "PPP", { locale: ru }) : "Выберите дату"}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  mode="single"
                  selected={startDate}
                  onSelect={handleStartDateChange}
                  initialFocus
                  locale={ru}
                />
              </PopoverContent>
            </Popover>
          </div>

          <div className="space-y-2">
            <Label htmlFor="end-date">Дата окончания</Label>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  id="end-date"
                  variant="outline"
                  className={cn(
                    "w-full justify-start gap-2 font-normal",
                    !endDate && "text-muted-foreground"
                  )}
                  data-testid="button-end-date"
                >
                  <CalendarIcon className="h-4 w-4" />
                  {endDate ? format(endDate, "PPP", { locale: ru }) : "Выберите дату"}
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-auto p-0" align="start">
                <Calendar
                  mode="single"
                  selected={endDate}
                  onSelect={handleEndDateChange}
                  initialFocus
                  locale={ru}
                />
              </PopoverContent>
            </Popover>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="status">Статус</Label>
            <Select
              value={filters.status || "all"}
              onValueChange={handleStatusChange}
            >
              <SelectTrigger id="status" data-testid="select-status">
                <SelectValue placeholder="Все статусы" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Все статусы</SelectItem>
                <SelectItem value="confirmed">Подтверждено</SelectItem>
                <SelectItem value="attended">Посещено</SelectItem>
                <SelectItem value="cancelled">Отменено</SelectItem>
                <SelectItem value="pending">Ожидает</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {staffList.length > 0 && (
            <div className="space-y-2">
              <Label htmlFor="staff">Сотрудник</Label>
              <Select
                value={filters.staffId?.toString() || "all"}
                onValueChange={handleStaffChange}
              >
                <SelectTrigger id="staff" data-testid="select-staff">
                  <SelectValue placeholder="Все сотрудники" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Все сотрудники</SelectItem>
                  {staffList.map((staff) => (
                    <SelectItem key={staff.id} value={staff.id.toString()}>
                      {staff.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="payment-type">Тип оплаты</Label>
          <Select
            value={filters.paymentType || "all"}
            onValueChange={handlePaymentTypeChange}
          >
            <SelectTrigger id="payment-type" data-testid="select-payment-type">
              <SelectValue placeholder="Все типы" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Все типы</SelectItem>
              <SelectItem value="cash">За деньги</SelectItem>
              <SelectItem value="subscription">По абонементу</SelectItem>
              <SelectItem value="mixed">Смешанная</SelectItem>
              <SelectItem value="unpaid">Не оплачено</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </CardContent>
    </Card>
  );
}
