import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { queryClient } from "@/lib/queryClient";

export interface LoadProgress {
  loaded: number;
  total: number;
  percentage: number;
  currentCompany?: string;
  companiesProcessed?: number;
  companiesTotal?: number;
}

export interface UseSalesLoaderOptions {
  startDate: string;
  endDate: string;
  companyId?: string;
  invalidateKeys?: string[];
  onSuccess?: () => void;
  onError?: (error: Error) => void;
}

export function useSalesLoader(options: UseSalesLoaderOptions) {
  const { toast } = useToast();
  const [loadProgress, setLoadProgress] = useState<LoadProgress | null>(null);

  const loadFromApiMutation = useMutation({
    mutationFn: async () => {
      console.log('[SalesLoader] Starting SSE load...', {
        startDate: options.startDate,
        endDate: options.endDate,
        companyId: options.companyId,
      });

      const requestBody: Record<string, string> = {
        start_date: options.startDate,
        end_date: options.endDate,
      };

      if (options.companyId && options.companyId !== "all") {
        requestBody.company_id = options.companyId;
      }

      return new Promise((resolve, reject) => {
        fetch('/api/sales/load-range', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(requestBody),
        })
          .then(response => {
            console.log('[SalesLoader] SSE response received:', response.status, response.statusText);
            if (!response.ok) {
              throw new Error(`Failed to start loading: ${response.status} ${response.statusText}`);
            }

            const reader = response.body?.getReader();
            const decoder = new TextDecoder();

            if (!reader) {
              reject(new Error('No response body'));
              return;
            }

            const processStream = async () => {
              let buffer = '';

              try {
                while (true) {
                  const { done, value } = await reader.read();
                  if (done) {
                    console.log('[SalesLoader] SSE stream ended');
                    break;
                  }

                  buffer += decoder.decode(value, { stream: true });

                  let newlineIndex;
                  while ((newlineIndex = buffer.indexOf('\n')) !== -1) {
                    const line = buffer.slice(0, newlineIndex).trim();
                    buffer = buffer.slice(newlineIndex + 1);

                    if (line.startsWith('data: ')) {
                      try {
                        const data = JSON.parse(line.slice(6));
                        console.log('[SalesLoader] SSE event received:', data);

                        if (data.type === 'progress') {
                          setLoadProgress({
                            loaded: data.loaded,
                            total: data.total,
                            percentage: data.percentage,
                            currentCompany: data.currentCompany,
                            companiesProcessed: data.companiesProcessed,
                            companiesTotal: data.companiesTotal,
                          });
                        } else if (data.type === 'complete') {
                          setLoadProgress(null);
                          resolve(data);
                        } else if (data.type === 'error') {
                          console.error('[SalesLoader] SSE error received:', data.message);
                          setLoadProgress(null);
                          reject(new Error(data.message || 'Failed to load sales'));
                        }
                      } catch (parseError) {
                        console.error('[SalesLoader] Failed to parse SSE message:', line, parseError);
                      }
                    }
                  }
                }
              } catch (error) {
                console.error('[SalesLoader] Stream processing error:', error);
                setLoadProgress(null);
                reject(error);
              }
            };

            processStream();
          })
          .catch(error => {
            console.error('[SalesLoader] Fetch error:', error);
            setLoadProgress(null);
            reject(error);
          });
      });
    },
    onSuccess: () => {
      // Invalidate specified query keys
      if (options.invalidateKeys) {
        options.invalidateKeys.forEach(key => {
          queryClient.invalidateQueries({ queryKey: [key] });
        });
      }

      toast({
        title: "Загрузка завершена",
        description: "Данные успешно загружены из API",
      });

      options.onSuccess?.();
    },
    onError: (error: Error) => {
      toast({
        title: "Ошибка загрузки",
        description: error.message || "Не удалось загрузить данные",
        variant: "destructive",
      });

      options.onError?.(error);
    },
  });

  return {
    loadFromApi: loadFromApiMutation.mutate,
    isLoading: loadFromApiMutation.isPending,
    loadProgress,
  };
}
