import { Response } from 'express';
import { storage } from './storage';
import { format } from 'date-fns';
import { ru } from 'date-fns/locale';

interface BookingForSms {
  id: number;
  company_id: number;
  datetime: string;
  client?: { id?: number; name?: string; phone?: string };
  clients?: Array<{ id?: number; name?: string; phone?: string }>;
  services?: Array<{ title?: string; cost?: number }>;
}

interface SmsJobConfig {
  bookings: BookingForSms[];
  templateName: string;
  messagePurpose: 'primary' | 'reminder';
  delayMin: number;
  delayMax: number;
}

interface SmsJob {
  id: string;
  status: 'running' | 'completed' | 'cancelled' | 'failed';
  total: number;
  sent: number;
  failed: number;
  currentIndex: number;
  lastResult?: { success: boolean; name: string; error?: string };
  startedAt: Date;
  config: SmsJobConfig;
  abortController: AbortController;
  sseClients: Set<Response>;
}

const activeJobs = new Map<string, SmsJob>();

function generateJobId(): string {
  return `sms_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

function cleanServiceCode(title: string): string {
  return title
    .replace(/^\[\d{5,}\]\s*/g, '')
    .replace(/^\d{5,}\s*/g, '')
    .replace(/^[A-Z]\d{2}\.\d+\s*/g, '')
    .trim();
}

function formatBookingDate(datetime: string, timezoneOffset: number, formatStr: string): string {
  const date = new Date(datetime);
  const utcTime = date.getTime() + date.getTimezoneOffset() * 60000;
  const localTime = new Date(utcTime + timezoneOffset * 3600000);
  return format(localTime, formatStr, { locale: ru });
}

function formatBookingTime(datetime: string, timezoneOffset: number): string {
  const date = new Date(datetime);
  const utcTime = date.getTime() + date.getTimezoneOffset() * 60000;
  const localTime = new Date(utcTime + timezoneOffset * 3600000);
  return format(localTime, 'HH:mm', { locale: ru });
}

async function substituteMacros(
  template: string, 
  booking: BookingForSms,
  companyDataMap: Map<number, any>
): Promise<string> {
  const clientName = booking.client?.name || booking.clients?.[0]?.name || "Клиент";
  const company = companyDataMap.get(booking.company_id);
  
  const allServices = booking.services || [];
  const cleanedTitles = allServices.map(s => cleanServiceCode(s.title || '')).filter(t => t);
  const serviceTitle = cleanedTitles.length > 0 ? cleanedTitles.join(' ') : "услуга";
  const servicePrice = allServices.reduce((sum, s) => sum + (s.cost || 0), 0);
  const formattedPrice = servicePrice > 0 ? `${servicePrice} ₽` : "";
  
  const timezoneOffset = company?.timezoneOffset || 3;
  const formattedDate = formatBookingDate(booking.datetime, timezoneOffset, "d MMMM");
  const formattedTime = formatBookingTime(booking.datetime, timezoneOffset);
  
  return template
    .replace(/{client_name}/g, clientName)
    .replace(/{visit_date}/g, formattedDate)
    .replace(/{visit_time}/g, formattedTime)
    .replace(/{service_title}/g, serviceTitle)
    .replace(/{service_price}/g, formattedPrice)
    .replace(/{branch_name}/g, company?.shortTitle || company?.publicTitle || company?.title || "Клиника")
    .replace(/{branch_address}/g, company?.address || "")
    .replace(/{branch_phone}/g, company?.phone || "")
    .replace(/{branch_city}/g, company?.city || "");
}

function sendSseEvent(job: SmsJob, event: string, data: any) {
  const message = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  job.sseClients.forEach(client => {
    try {
      client.write(message);
    } catch (e) {
      job.sseClients.delete(client);
    }
  });
}

async function uniquifyTemplate(template: string): Promise<{ success: boolean; text?: string; error?: string }> {
  try {
    const response = await fetch('http://localhost:5000/api/ai/uniquify-template', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ template, preserveDigitBlock: true }),
    });
    
    if (!response.ok) {
      if (response.status === 429) {
        return { success: false, error: 'rate_limit' };
      }
      return { success: false, error: `HTTP ${response.status}` };
    }
    
    const result = await response.json();
    if (result.success && result.data?.uniquified) {
      return { success: true, text: result.data.uniquified };
    }
    return { success: false, error: result.message || 'Uniquify failed' };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

async function sendSms(params: {
  phone: string;
  message: string;
  bookingId: number;
  companyId: number;
  clientId?: number;
  clientName?: string;
  messagePurpose: string;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const actionMappings = { "1": "confirm", "2": "transfer", "3": "cancel" };
    
    const response = await fetch('http://localhost:5000/api/sms/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        phone: params.phone,
        message: params.message,
        bookingId: params.bookingId,
        companyId: params.companyId,
        clientId: params.clientId,
        clientName: params.clientName,
        actionMappings,
        skipUniquify: true,
        messagePurpose: params.messagePurpose,
      }),
    });
    
    if (!response.ok) {
      if (response.status === 429) {
        return { success: false, error: 'rate_limit' };
      }
      const result = await response.json();
      return { success: false, error: result.message || `HTTP ${response.status}` };
    }
    
    const result = await response.json();
    return { success: result.success, error: result.message };
  } catch (error: any) {
    return { success: false, error: error.message };
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function processJob(job: SmsJob) {
  const { config } = job;
  const MAX_RETRIES = 3;
  const RETRY_DELAY = 5000;
  
  const companies = await storage.getCompanies();
  const companyDataMap = new Map(companies.map(c => [c.id, c]));
  
  const templates = await storage.getSmsTemplates();
  const template = templates.find(t => 
    t.name === config.templateName || 
    (config.messagePurpose === 'reminder' && t.templateType === 'reminder')
  );
  
  if (!template) {
    job.status = 'failed';
    sendSseEvent(job, 'error', { message: `Шаблон "${config.templateName}" не найден` });
    sendSseEvent(job, 'complete', { status: 'failed', sent: 0, failed: job.total });
    return;
  }
  
  sendSseEvent(job, 'started', { 
    jobId: job.id, 
    total: job.total,
    templateName: config.templateName,
  });
  
  for (let i = 0; i < config.bookings.length; i++) {
    if (job.abortController.signal.aborted) {
      job.status = 'cancelled';
      sendSseEvent(job, 'cancelled', { sent: job.sent, failed: job.failed, remaining: job.total - i });
      return;
    }
    
    const booking = config.bookings[i];
    job.currentIndex = i;
    
    const clientPhone = booking.client?.phone || booking.clients?.[0]?.phone;
    const clientName = booking.client?.name || booking.clients?.[0]?.name || 'Клиент';
    const clientId = booking.client?.id || booking.clients?.[0]?.id;
    
    if (!clientPhone) {
      job.failed++;
      job.lastResult = { success: false, name: clientName, error: 'Нет телефона' };
      sendSseEvent(job, 'progress', {
        current: i + 1,
        total: job.total,
        sent: job.sent,
        failed: job.failed,
        lastResult: job.lastResult,
        status: 'sending',
      });
      continue;
    }
    
    sendSseEvent(job, 'progress', {
      current: i + 1,
      total: job.total,
      sent: job.sent,
      failed: job.failed,
      clientName,
      status: 'sending',
    });
    
    let uniquifiedText: string | null = null;
    for (let retry = 0; retry < MAX_RETRIES; retry++) {
      const uniquifyResult = await uniquifyTemplate(template.content);
      if (uniquifyResult.success && uniquifyResult.text) {
        uniquifiedText = uniquifyResult.text;
        break;
      }
      if (uniquifyResult.error === 'rate_limit' && retry < MAX_RETRIES - 1) {
        console.log(`[SMS Autopilot] Rate limited on uniquify, retrying in ${RETRY_DELAY/1000}s...`);
        await sleep(RETRY_DELAY);
      } else if (retry === MAX_RETRIES - 1) {
        uniquifiedText = template.content;
        console.log(`[SMS Autopilot] Uniquify failed after ${MAX_RETRIES} retries, using original template`);
      }
    }
    
    const message = await substituteMacros(uniquifiedText || template.content, booking, companyDataMap);
    
    let sendSuccess = false;
    let sendError: string | undefined;
    
    for (let retry = 0; retry < MAX_RETRIES; retry++) {
      const result = await sendSms({
        phone: clientPhone,
        message,
        bookingId: booking.id,
        companyId: booking.company_id,
        clientId,
        clientName,
        messagePurpose: config.messagePurpose,
      });
      
      if (result.success) {
        sendSuccess = true;
        break;
      }
      
      sendError = result.error;
      if (result.error === 'rate_limit' && retry < MAX_RETRIES - 1) {
        console.log(`[SMS Autopilot] Rate limited on send, retrying in ${RETRY_DELAY/1000}s...`);
        await sleep(RETRY_DELAY);
      }
    }
    
    if (sendSuccess) {
      job.sent++;
      job.lastResult = { success: true, name: clientName };
    } else {
      job.failed++;
      job.lastResult = { success: false, name: clientName, error: sendError };
    }
    
    sendSseEvent(job, 'progress', {
      current: i + 1,
      total: job.total,
      sent: job.sent,
      failed: job.failed,
      lastResult: job.lastResult,
      status: i + 1 < config.bookings.length ? 'waiting' : 'completing',
    });
    
    if (i + 1 < config.bookings.length && !job.abortController.signal.aborted) {
      const delay = Math.floor(Math.random() * (config.delayMax - config.delayMin + 1)) + config.delayMin;
      
      sendSseEvent(job, 'waiting', {
        nextIn: delay,
        current: i + 1,
        total: job.total,
      });
      
      for (let countdown = delay; countdown > 0; countdown--) {
        if (job.abortController.signal.aborted) break;
        await sleep(1000);
        
        if (countdown % 5 === 0 || countdown <= 5) {
          sendSseEvent(job, 'countdown', { remaining: countdown });
        }
      }
    }
  }
  
  job.status = 'completed';
  sendSseEvent(job, 'complete', {
    status: 'completed',
    sent: job.sent,
    failed: job.failed,
    total: job.total,
  });
}

export function startSmsAutopilot(config: SmsJobConfig): { jobId: string } {
  const jobId = generateJobId();
  
  const job: SmsJob = {
    id: jobId,
    status: 'running',
    total: config.bookings.length,
    sent: 0,
    failed: 0,
    currentIndex: 0,
    startedAt: new Date(),
    config,
    abortController: new AbortController(),
    sseClients: new Set(),
  };
  
  activeJobs.set(jobId, job);
  
  processJob(job).finally(() => {
    setTimeout(() => {
      activeJobs.delete(jobId);
    }, 60000);
  });
  
  return { jobId };
}

export function cancelSmsAutopilot(jobId: string): boolean {
  const job = activeJobs.get(jobId);
  if (!job) return false;
  
  job.abortController.abort();
  return true;
}

export function getSmsAutopilotStatus(jobId: string): SmsJob | null {
  return activeJobs.get(jobId) || null;
}

export function subscribeSseClient(jobId: string, res: Response): boolean {
  const job = activeJobs.get(jobId);
  if (!job) return false;
  
  job.sseClients.add(res);
  
  sendSseEvent(job, 'connected', {
    jobId: job.id,
    status: job.status,
    total: job.total,
    sent: job.sent,
    failed: job.failed,
    currentIndex: job.currentIndex,
  });
  
  res.on('close', () => {
    job.sseClients.delete(res);
  });
  
  return true;
}
