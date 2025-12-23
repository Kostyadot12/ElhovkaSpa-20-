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
 * YClients datetime уже хранит локальное время филиала, конвертация не нужна
 */
export function formatBookingTime(unixTimestamp: number): string {
  const date = new Date(unixTimestamp * 1000);
  const hours = date.getUTCHours().toString().padStart(2, '0');
  const minutes = date.getUTCMinutes().toString().padStart(2, '0');
  return `${hours}:${minutes}`;
}

/**
 * Форматирует дату записи
 * YClients datetime уже хранит локальное время филиала, конвертация не нужна
 */
export function formatBookingDate(unixTimestamp: number, formatStr: string = "d MMM"): string {
  const date = new Date(unixTimestamp * 1000);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  const dateForFormat = new Date(year, month, day);
  return format(dateForFormat, formatStr, { locale: ru });
}

/**
 * Форматирует полную дату записи (день недели, число, месяц, год)
 * YClients datetime уже хранит локальное время филиала, конвертация не нужна
 */
export function formatBookingFullDate(unixTimestamp: number): string {
  const date = new Date(unixTimestamp * 1000);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const day = date.getUTCDate();
  const dateForFormat = new Date(year, month, day);
  return format(dateForFormat, "EEEE, d MMMM yyyy", { locale: ru });
}
