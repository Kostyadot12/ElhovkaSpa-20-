import { startOfWeek, endOfWeek, startOfMonth, endOfMonth, subMonths, subWeeks } from "date-fns";
import { ru } from "date-fns/locale";

export interface DateRange {
  from: Date;
  to: Date;
}

export type DatePreset = 
  | "all"
  | "today"
  | "tomorrow"
  | "day-after-tomorrow"
  | "yesterday"
  | "this-week"
  | "last-week"
  | "this-month"
  | "last-month"
  | "custom";

export interface DatePresetOption {
  label: string;
  value: DatePreset;
  getRange: () => DateRange;
}

function getToday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function getYesterday(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
}

function getTomorrow(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
}

function getDayAfterTomorrow(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 2);
}

export const DATE_PRESETS: DatePresetOption[] = [
  {
    label: "Сегодня",
    value: "today",
    getRange: () => {
      const today = getToday();
      return { from: today, to: today };
    },
  },
  {
    label: "Завтра",
    value: "tomorrow",
    getRange: () => {
      const tomorrow = getTomorrow();
      return { from: tomorrow, to: tomorrow };
    },
  },
  {
    label: "Послезавтра",
    value: "day-after-tomorrow",
    getRange: () => {
      const dayAfterTomorrow = getDayAfterTomorrow();
      return { from: dayAfterTomorrow, to: dayAfterTomorrow };
    },
  },
  {
    label: "Вчера",
    value: "yesterday",
    getRange: () => {
      const yesterday = getYesterday();
      return { from: yesterday, to: yesterday };
    },
  },
  {
    label: "Эта неделя",
    value: "this-week",
    getRange: () => {
      const today = getToday();
      return {
        from: startOfWeek(today, { locale: ru }),
        to: endOfWeek(today, { locale: ru }),
      };
    },
  },
  {
    label: "Прошлая неделя",
    value: "last-week",
    getRange: () => {
      const lastWeek = subWeeks(getToday(), 1);
      return {
        from: startOfWeek(lastWeek, { locale: ru }),
        to: endOfWeek(lastWeek, { locale: ru }),
      };
    },
  },
  {
    label: "Этот месяц",
    value: "this-month",
    getRange: () => {
      const today = getToday();
      return {
        from: startOfMonth(today),
        to: endOfMonth(today),
      };
    },
  },
  {
    label: "Прошлый месяц",
    value: "last-month",
    getRange: () => {
      const lastMonth = subMonths(getToday(), 1);
      return {
        from: startOfMonth(lastMonth),
        to: endOfMonth(lastMonth),
      };
    },
  },
];

export function formatDateForAPI(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getDateRangeTimestamps(range: DateRange): { startDate: string; endDate: string } {
  const startTimestamp = Math.floor(range.from.getTime() / 1000);
  const endOfDay = new Date(range.to);
  endOfDay.setHours(23, 59, 59, 999);
  const endTimestamp = Math.floor(endOfDay.getTime() / 1000);
  
  return {
    startDate: startTimestamp.toString(),
    endDate: endTimestamp.toString(),
  };
}
