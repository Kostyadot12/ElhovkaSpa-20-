import { storage } from './storage';
import { decrypt } from './encryption';

export async function uniquifyTemplate(template: string, preserveDigitBlock = true): Promise<{ success: boolean; text?: string; error?: string }> {
  try {
    const settings = await storage.getAiSettings();
    if (!settings?.apiKeyEncrypted || !settings.isEnabled) {
      return { 
        success: false, 
        error: 'AI уникализация отключена'
      };
    }
    
    let decryptedKey: string;
    try {
      decryptedKey = decrypt(settings.apiKeyEncrypted);
    } catch (e) {
      return { 
        success: false, 
        error: 'Не удалось расшифровать API ключ'
      };
    }
    
    const mandatoryRules = `
КРИТИЧЕСКИ ВАЖНЫЕ ПРАВИЛА (НАРУШАТЬ НЕЛЬЗЯ):
1. СОХРАНИ ВСЕ МАКРОСЫ без изменений: {client_name}, {visit_date}, {visit_time}, {service_title}, {service_price}, {branch_address} - эти конструкции в фигурных скобках НЕЛЬЗЯ менять, удалять или переводить
${preserveDigitBlock ? `2. СОХРАНИ БЛОК С ЦИФРАМИ ДОСЛОВНО БЕЗ ЛЮБЫХ ИЗМЕНЕНИЙ:
"Для подтверждения/отмены или переноса записи - ответьте одной цифрой:

1 - Подтвердить запись
2 - Перенести запись  
3 - Отменить запись"

ЭТОТ БЛОК ДОЛЖЕН ОСТАТЬСЯ ТОЧНО ТАКИМ ЖЕ, СЛОВО В СЛОВО!` : ''}
3. НИКОГДА НЕ ИСПОЛЬЗУЙ слова "стоимость", "цена", "оплата", "заплатить", "платёж", "тариф" и любые слова о деньгах
4. НИКОГДА НЕ ИСПОЛЬЗУЙ эмодзи и смайлики

Верни ТОЛЬКО перефразированный текст, без пояснений и комментариев.`;
    
    const userPrompt = settings.systemPrompt || 'Перефразируй текст SMS, сохраняя смысл. Используй вежливый деловой тон.';
    const templateSystemPrompt = `${userPrompt}\n\n${mandatoryRules}`;

    const MAX_RETRIES = 3;
    const RETRY_DELAYS = [0, 3000, 5000];
    
    let lastError = '';
    
    const baseUrl = settings.baseUrl || 'https://api.moonshot.ai/v1';
    const model = settings.model || 'kimi-k2-0711-preview';
    
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      if (attempt > 1) {
        console.log(`[AI Service] Retry ${attempt}/${MAX_RETRIES} after ${RETRY_DELAYS[attempt-1]}ms...`);
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAYS[attempt - 1]));
      }
      
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 60000);
        
        const response = await fetch(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${decryptedKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: model,
            messages: [
              { role: 'system', content: templateSystemPrompt },
              { role: 'user', content: template }
            ],
            temperature: settings.temperature ?? 0.7,
            max_tokens: 500,
            stream: false,
          }),
          signal: controller.signal,
        });
        
        clearTimeout(timeoutId);
        
        if (response.status === 429) {
          lastError = 'rate_limit';
          console.log(`[AI Service] Rate limited (attempt ${attempt}/${MAX_RETRIES})`);
          continue;
        }
        
        if (!response.ok) {
          const errorData = await response.json();
          lastError = errorData.error?.message || `HTTP ${response.status}`;
          console.error(`[AI Service] API error:`, lastError);
          continue;
        }
        
        const data = await response.json();
        const uniquified = data.choices?.[0]?.message?.content?.trim();
        
        if (!uniquified) {
          lastError = 'Empty response from AI';
          continue;
        }
        
        console.log(`[AI Service] Successfully uniquified template`);
        return { success: true, text: uniquified };
        
      } catch (error: any) {
        lastError = error.message || 'Unknown error';
        console.error(`[AI Service] Error (attempt ${attempt}):`, lastError);
      }
    }
    
    return { success: false, error: lastError || 'Uniquify failed after retries' };
    
  } catch (error: any) {
    console.error('[AI Service] Unexpected error:', error);
    return { success: false, error: error.message };
  }
}
