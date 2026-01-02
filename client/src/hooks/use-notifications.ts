import { useState, useEffect, useCallback, useRef, createContext, useContext } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { BookingRecord, YClientsApiResponse } from "@shared/schema";

interface NotificationState {
  newCancellationsCount: number;
  newTransfersCount: number;
  newConfirmationsCount: number;
  markCancellationsSeen: () => void;
  markTransfersSeen: () => void;
  markConfirmationsSeen: () => void;
}

const STORAGE_KEYS = {
  SEEN_CANCELLATIONS: "seen_cancellation_ids",
  SEEN_TRANSFERS: "seen_transfer_ids",
  SEEN_CONFIRMATIONS: "seen_confirmation_ids",
  LAST_NOTIFICATION_TIME: "last_notification_time",
};

const NOTIFICATION_COOLDOWN_MS = 3000;

function getSeenIds(key: string): Set<number> {
  try {
    const stored = localStorage.getItem(key);
    if (stored) {
      return new Set(JSON.parse(stored));
    }
  } catch {
  }
  return new Set();
}

function setSeenIds(key: string, ids: Set<number>) {
  try {
    localStorage.setItem(key, JSON.stringify(Array.from(ids)));
  } catch {
  }
}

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
  const [newCancellationsCount, setNewCancellationsCount] = useState(0);
  const [newTransfersCount, setNewTransfersCount] = useState(0);
  const [newConfirmationsCount, setNewConfirmationsCount] = useState(0);
  const prevCancellationIdsRef = useRef<Set<number>>(new Set());
  const prevTransferIdsRef = useRef<Set<number>>(new Set());
  const prevConfirmationIdsRef = useRef<Set<number>>(new Set());
  const isInitializedRef = useRef(false);

  const now = new Date();
  const startOfDay = new Date(now);
  startOfDay.setHours(0, 0, 0, 0);
  const endOfWeek = new Date(now);
  endOfWeek.setDate(endOfWeek.getDate() + 7);
  endOfWeek.setHours(23, 59, 59, 999);
  
  const startTimestamp = Math.floor(startOfDay.getTime() / 1000).toString();
  const endTimestamp = Math.floor(endOfWeek.getTime() / 1000).toString();

  const { data: bookingsResponse } = useQuery<YClientsApiResponse<BookingRecord[]>>({
    queryKey: ["/api/bookings/notifications", startTimestamp, endTimestamp],
    queryFn: async () => {
      const queryParams = new URLSearchParams({
        start_date: startTimestamp,
        end_date: endTimestamp,
        count: "1000",
      });
      const response = await fetch(`/api/bookings?${queryParams.toString()}`);
      if (!response.ok) {
        throw new Error("Failed to fetch bookings");
      }
      return response.json();
    },
    refetchInterval: 15000,
    staleTime: 10000,
  });

  const bookings = bookingsResponse?.data || [];
  const allBookingIds = bookings.map(b => b.id);

  const { data: clientResponsesResponse } = useQuery<{ 
    success: boolean; 
    data: Record<number, string> 
  }>({
    queryKey: ['/api/confirmations/client-responses/notifications', allBookingIds.sort().join(',')],
    queryFn: async () => {
      if (allBookingIds.length === 0) {
        return { success: true, data: {} };
      }
      const response = await apiRequest('POST', '/api/confirmations/client-responses', { bookingIds: allBookingIds });
      return response.json();
    },
    enabled: allBookingIds.length > 0,
    refetchInterval: 15000,
    staleTime: 10000,
  });
  
  const clientResponsesMap = clientResponsesResponse?.data || {};

  useEffect(() => {
    const cancellationIds = new Set<number>();
    const transferIds = new Set<number>();
    const confirmationIds = new Set<number>();
    
    for (const [idStr, response] of Object.entries(clientResponsesMap)) {
      const id = parseInt(idStr, 10);
      if (response === 'cancel') {
        cancellationIds.add(id);
      } else if (response === 'transfer') {
        transferIds.add(id);
      } else if (response === 'confirm') {
        confirmationIds.add(id);
      }
    }

    const seenCancellations = getSeenIds(STORAGE_KEYS.SEEN_CANCELLATIONS);
    const seenTransfers = getSeenIds(STORAGE_KEYS.SEEN_TRANSFERS);
    const seenConfirmations = getSeenIds(STORAGE_KEYS.SEEN_CONFIRMATIONS);

    const newCancellations = Array.from(cancellationIds).filter(id => !seenCancellations.has(id));
    const newTransfers = Array.from(transferIds).filter(id => !seenTransfers.has(id));
    const newConfirmations = Array.from(confirmationIds).filter(id => !seenConfirmations.has(id));

    setNewCancellationsCount(newCancellations.length);
    setNewTransfersCount(newTransfers.length);
    setNewConfirmationsCount(newConfirmations.length);

    if (isInitializedRef.current) {
      const prevCancellations = prevCancellationIdsRef.current;
      const prevTransfers = prevTransferIdsRef.current;
      const prevConfirmations = prevConfirmationIdsRef.current;
      
      const trulyNewCancellations = newCancellations.filter(id => !prevCancellations.has(id) && !seenCancellations.has(id));
      const trulyNewTransfers = newTransfers.filter(id => !prevTransfers.has(id) && !seenTransfers.has(id));
      const trulyNewConfirmations = newConfirmations.filter(id => !prevConfirmations.has(id) && !seenConfirmations.has(id));
      
      if (trulyNewCancellations.length > 0 || trulyNewTransfers.length > 0 || trulyNewConfirmations.length > 0) {
        playNotificationSound();
      }
    } else {
      isInitializedRef.current = true;
    }

    prevCancellationIdsRef.current = cancellationIds;
    prevTransferIdsRef.current = transferIds;
    prevConfirmationIdsRef.current = confirmationIds;
  }, [clientResponsesMap]);

  const markCancellationsSeen = useCallback(() => {
    const cancellationIds = new Set<number>();
    for (const [idStr, response] of Object.entries(clientResponsesMap)) {
      if (response === 'cancel') {
        cancellationIds.add(parseInt(idStr, 10));
      }
    }
    
    const seenCancellations = getSeenIds(STORAGE_KEYS.SEEN_CANCELLATIONS);
    cancellationIds.forEach(id => seenCancellations.add(id));
    setSeenIds(STORAGE_KEYS.SEEN_CANCELLATIONS, seenCancellations);
    setNewCancellationsCount(0);
  }, [clientResponsesMap]);

  const markTransfersSeen = useCallback(() => {
    const transferIds = new Set<number>();
    for (const [idStr, response] of Object.entries(clientResponsesMap)) {
      if (response === 'transfer') {
        transferIds.add(parseInt(idStr, 10));
      }
    }
    
    const seenTransfers = getSeenIds(STORAGE_KEYS.SEEN_TRANSFERS);
    transferIds.forEach(id => seenTransfers.add(id));
    setSeenIds(STORAGE_KEYS.SEEN_TRANSFERS, seenTransfers);
    setNewTransfersCount(0);
  }, [clientResponsesMap]);

  const markConfirmationsSeen = useCallback(() => {
    const confirmationIds = new Set<number>();
    for (const [idStr, response] of Object.entries(clientResponsesMap)) {
      if (response === 'confirm') {
        confirmationIds.add(parseInt(idStr, 10));
      }
    }
    
    const seenConfirmations = getSeenIds(STORAGE_KEYS.SEEN_CONFIRMATIONS);
    confirmationIds.forEach(id => seenConfirmations.add(id));
    setSeenIds(STORAGE_KEYS.SEEN_CONFIRMATIONS, seenConfirmations);
    setNewConfirmationsCount(0);
  }, [clientResponsesMap]);

  return {
    newCancellationsCount,
    newTransfersCount,
    newConfirmationsCount,
    markCancellationsSeen,
    markTransfersSeen,
    markConfirmationsSeen,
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
