import { useState, useEffect } from "react";
import { Calendar as CalendarIcon, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { format, isSameDay } from "date-fns";
import { ru } from "date-fns/locale";
import { DateRange, DatePreset, DATE_PRESETS } from "@/lib/date-utils";

interface DateRangeSelectorProps {
  value: DateRange;
  onChange: (range: DateRange, preset?: DatePreset) => void;
  selectedPreset?: DatePreset;
}

export function DateRangeSelector({ value, onChange, selectedPreset }: DateRangeSelectorProps) {
  const [open, setOpen] = useState(false);
  const [tempRange, setTempRange] = useState<{ from?: Date; to?: Date }>({ from: value.from, to: value.to });

  // Sync tempRange when value changes from outside (e.g., preset selection)
  useEffect(() => {
    if (selectedPreset !== "custom") {
      setTempRange({ from: value.from, to: value.to });
    }
  }, [value, selectedPreset]);

  const handlePresetClick = (preset: DatePreset) => {
    const presetOption = DATE_PRESETS.find(p => p.value === preset);
    if (presetOption) {
      const range = presetOption.getRange();
      onChange(range, preset);
      setOpen(false);
    }
  };

  const handleCustomRangeSelect = (dates: { from?: Date; to?: Date } | undefined) => {
    if (!dates) return;
    
    // Update temporary range state
    setTempRange(dates);
    
    // Only update parent state when we have both from and to dates
    if (dates.from && dates.to) {
      const newRange = {
        from: dates.from,
        to: dates.to,
      };
      
      onChange(newRange, "custom");
      
      // Always close popover when both dates are selected
      setOpen(false);
    }
  };

  const getDisplayText = (): string => {
    if (selectedPreset && selectedPreset !== "custom") {
      const preset = DATE_PRESETS.find(p => p.value === selectedPreset);
      return preset?.label || "Выберите период";
    }

    if (isSameDay(value.from, value.to)) {
      return format(value.from, "d MMMM yyyy", { locale: ru });
    }

    return `${format(value.from, "d MMM", { locale: ru })} - ${format(value.to, "d MMM yyyy", { locale: ru })}`;
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          className="justify-between text-left font-normal min-w-[240px]"
          data-testid="button-date-range-picker"
        >
          <div className="flex items-center gap-2">
            <CalendarIcon className="h-4 w-4" />
            <span>{getDisplayText()}</span>
          </div>
          <ChevronDown className="h-4 w-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <div className="flex">
          <div className="border-r p-3 space-y-1 min-w-[140px]">
            <div className="text-xs font-semibold text-muted-foreground mb-2 px-2">
              Быстрый выбор
            </div>
            {DATE_PRESETS.map((preset) => (
              <Button
                key={preset.value}
                variant="ghost"
                size="sm"
                className={cn(
                  "w-full justify-start font-normal",
                  selectedPreset === preset.value && "bg-accent"
                )}
                onClick={() => handlePresetClick(preset.value)}
                data-testid={`preset-${preset.value}`}
              >
                {preset.label}
              </Button>
            ))}
            <Separator className="my-2" />
            <Button
              variant="ghost"
              size="sm"
              className={cn(
                "w-full justify-start font-normal",
                selectedPreset === "custom" && "bg-accent"
              )}
              onClick={() => {}}
              data-testid="preset-custom"
            >
              Произвольный
            </Button>
          </div>
          <div className="p-3">
            <Calendar
              mode="range"
              selected={{
                from: tempRange.from,
                to: tempRange.to,
              }}
              onSelect={handleCustomRangeSelect}
              numberOfMonths={2}
              locale={ru}
              data-testid="calendar-custom-range"
            />
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
