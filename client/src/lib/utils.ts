import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import { format } from "date-fns"
import { ru } from "date-fns/locale"

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Маскирует последние 2 цифры телефона для конфиденциальности
 * Например: 79152999780 -> 791529997**
 */
export function maskPhone(phone: string): string {
  if (!phone || phone.length < 2) return phone;
  return phone.slice(0, -2) + "**";
}

/**
 * Форматирует время записи в HH:mm
 * YClients datetime хранит UTC время, нужно добавить offset часового пояса филиала
 * @param unixTimestamp Unix timestamp datetime записи
 * @param timezoneOffset Смещение часового пояса филиала (3 = Москва, 5 = Уфа)
 */
export function formatBookingTime(unixTimestamp: number, timezoneOffset: number = 3): string {
  // Добавляем offset филиала к UTC времени
  const localTimestamp = unixTimestamp + (timezoneOffset * 3600);
  const date = new Date(localTimestamp * 1000);
  const hours = date.getUTCHours().toString().padStart(2, '0');
  const minutes = date.getUTCMinutes().toString().padStart(2, '0');
  return `${hours}:${minutes}`;
}

/**
 * Форматирует дату записи
 * @param unixTimestamp Unix timestamp datetime записи  
 * @param timezoneOffset Смещение часового пояса филиала (3 = Москва, 5 = Уфа)
 * @param formatStr Формат даты для date-fns
 */
export function formatBookingDate(unixTimestamp: number, timezoneOffset: number = 3, formatStr: string = "d MMM"): string {
  const localTimestamp = unixTimestamp + (timezoneOffset * 3600);
  const date = new Date(localTimestamp * 1000);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  const dateForFormat = new Date(year, month, day);
  return format(dateForFormat, formatStr, { locale: ru });
}

/**
 * Форматирует полную дату записи (день недели, число, месяц, год)
 * @param unixTimestamp Unix timestamp datetime записи
 * @param timezoneOffset Смещение часового пояса филиала (3 = Москва, 5 = Уфа)
 */
export function formatBookingFullDate(unixTimestamp: number, timezoneOffset: number = 3): string {
  const localTimestamp = unixTimestamp + (timezoneOffset * 3600);
  const date = new Date(localTimestamp * 1000);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  const dateForFormat = new Date(year, month, day);
  return format(dateForFormat, "EEEE, d MMMM yyyy", { locale: ru });
}
