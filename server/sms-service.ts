import { storage } from './storage';

function normalizePhone(phone: string): string {
  let normalized = phone.replace(/\D/g, '');
  if (normalized.startsWith('8') && normalized.length === 11) {
    normalized = '7' + normalized.substring(1);
  }
  if (!normalized.startsWith('7') && normalized.length === 10) {
    normalized = '7' + normalized;
  }
  return normalized;
}

export interface SendSmsParams {
  phone: string;
  message: string;
  bookingId: number;
  companyId: number;
  clientId?: number;
  clientName?: string;
  messagePurpose?: string;
  actionMappings?: Record<string, string>;
}

export async function sendSms(params: SendSmsParams): Promise<{ success: boolean; error?: string }> {
  try {
    const { phone, message, bookingId, companyId, clientId, clientName, messagePurpose = 'primary' } = params;
    const actionMappings = params.actionMappings || { "1": "confirm", "2": "transfer", "3": "cancel" };
    
    const normalizedPhone = normalizePhone(phone);
    if (normalizedPhone.length < 10) {
      return { success: false, error: 'Некорректный номер телефона' };
    }
    
    const formattedPhone = `+${normalizedPhone}`;
    const hasActions = actionMappings && Object.keys(actionMappings).length > 0;
    
    const apiKey = process.env.TEXTBEE_API_KEY;
    const deviceId = process.env.TEXTBEE_DEVICE_ID;
    
    if (!apiKey || !deviceId) {
      const smsMessage = await storage.createSmsMessage({
        phone: normalizedPhone,
        message,
        direction: 'outgoing',
        status: 'sent',
        bookingId: bookingId || null,
        companyId: companyId || null,
        clientId: clientId || null,
        clientName: clientName || null,
        textbeeMessageId: `test_${Date.now()}`,
        actionMappings: hasActions ? JSON.stringify(actionMappings) : null,
        isActionPending: hasActions,
        messagePurpose: messagePurpose,
      });
      
      console.log(`[SMS Service TEST MODE] SMS saved (API not configured)`);
      return { success: true };
    }

    const textbeeUrl = `https://api.textbee.dev/api/v1/gateway/devices/${deviceId}/send-sms`;
    
    console.log(`[SMS Service] Sending SMS to ${formattedPhone}...`);
    
    const textbeeResponse = await fetch(textbeeUrl, {
      method: 'POST',
      headers: {
        'x-api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        recipients: [formattedPhone],
        message,
      }),
    });

    const textbeeResult = await textbeeResponse.json();
    
    if (!textbeeResponse.ok) {
      console.error('[SMS Service] API Error:', textbeeResult);
      
      await storage.createSmsMessage({
        phone: normalizedPhone,
        message,
        direction: 'outgoing',
        status: 'failed',
        bookingId: bookingId || null,
        companyId: companyId || null,
        clientId: clientId || null,
        clientName: clientName || null,
        actionMappings: hasActions ? JSON.stringify(actionMappings) : null,
        isActionPending: false,
        messagePurpose: messagePurpose,
      });
      
      if (textbeeResponse.status === 429) {
        return { success: false, error: 'rate_limit' };
      }
      return { success: false, error: textbeeResult.message || `HTTP ${textbeeResponse.status}` };
    }

    console.log(`[SMS Service] SMS sent successfully`);

    await storage.createSmsMessage({
      phone: normalizedPhone,
      message,
      direction: 'outgoing',
      status: 'sent',
      bookingId: bookingId || null,
      companyId: companyId || null,
      clientId: clientId || null,
      clientName: clientName || null,
      textbeeMessageId: textbeeResult.data?.messageId || textbeeResult.messageId || null,
      actionMappings: hasActions ? JSON.stringify(actionMappings) : null,
      isActionPending: hasActions,
      messagePurpose: messagePurpose,
    });

    return { success: true };
    
  } catch (error: any) {
    console.error('[SMS Service] Error:', error);
    return { success: false, error: error.message };
  }
}
