import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"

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
