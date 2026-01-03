import { useState, useEffect, useRef, createContext, useContext } from "react";
import { useQuery } from "@tanstack/react-query";
import { SmsMessage } from "@shared/schema";

interface NotificationState {
  cancellationsCount: number;
  transfersCount: number;
}

const STORAGE_KEYS = {
  LAST_NOTIFICATION_TIME: "last_notification_time",
  PREV_CANCELLATIONS_COUNT: "prev_cancellations_count",
  PREV_TRANSFERS_COUNT: "prev_transfers_count",
};

const NOTIFICATION_COOLDOWN_MS = 3000;

function playNotificationSound() {
  const lastTime = localStorage.getItem(STORAGE_KEYS.LAST_NOTIFICATION_TIME);
  const now = Date.now();
  
  if (lastTime && now - parseInt(lastTime, 10) < NOTIFICATION_COOLDOWN_MS) {
    return;
  }
  
  localStorage.setItem(STORAGE_KEYS.LAST_NOTIFICATION_TIME, now.toString());
  
  try {
    const audioContext = new (window.AudioContext || (window as any).webkitAudioContext)();
    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();
    
    oscillator.connect(gainNode);
    gainNode.connect(audioContext.destination);
    
    oscillator.frequency.setValueAtTime(800, audioContext.currentTime);
    oscillator.frequency.setValueAtTime(600, audioContext.currentTime + 0.1);
    oscillator.frequency.setValueAtTime(800, audioContext.currentTime + 0.2);
    
    gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(0.01, audioContext.currentTime + 0.3);
    
    oscillator.start(audioContext.currentTime);
    oscillator.stop(audioContext.currentTime + 0.3);
  } catch {
  }
}

export function useNotifications(): NotificationState {
  const [cancellationsCount, setCancellationsCount] = useState(0);
  const [transfersCount, setTransfersCount] = useState(0);
  const isInitializedRef = useRef(false);

  const { data: transfersResponse } = useQuery<{
    success: boolean;
    data: SmsMessage[];
  }>({
    queryKey: ["/api/transfers"],
    refetchInterval: 15000,
    staleTime: 10000,
  });

  const { data: cancellationsResponse } = useQuery<{
    success: boolean;
    data: SmsMessage[];
  }>({
    queryKey: ["/api/cancellations"],
    refetchInterval: 15000,
    staleTime: 10000,
  });

  const transfers = transfersResponse?.data || [];
  const cancellations = cancellationsResponse?.data || [];

  useEffect(() => {
    const newTransfersCount = transfers.length;
    const newCancellationsCount = cancellations.length;

    if (isInitializedRef.current) {
      const prevTransfers = parseInt(localStorage.getItem(STORAGE_KEYS.PREV_TRANSFERS_COUNT) || "0", 10);
      const prevCancellations = parseInt(localStorage.getItem(STORAGE_KEYS.PREV_CANCELLATIONS_COUNT) || "0", 10);
      
      if (newTransfersCount > prevTransfers || newCancellationsCount > prevCancellations) {
        playNotificationSound();
      }
    } else {
      isInitializedRef.current = true;
    }

    localStorage.setItem(STORAGE_KEYS.PREV_TRANSFERS_COUNT, newTransfersCount.toString());
    localStorage.setItem(STORAGE_KEYS.PREV_CANCELLATIONS_COUNT, newCancellationsCount.toString());

    setTransfersCount(newTransfersCount);
    setCancellationsCount(newCancellationsCount);
  }, [transfers.length, cancellations.length]);

  return {
    cancellationsCount,
    transfersCount,
  };
}

const NotificationsContext = createContext<NotificationState | null>(null);

export const NotificationsProvider = NotificationsContext.Provider;

export function useNotificationsContext(): NotificationState {
  const context = useContext(NotificationsContext);
  if (!context) {
    throw new Error("useNotificationsContext must be used within NotificationsProvider");
  }
  return context;
}
