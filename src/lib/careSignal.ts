/**
 * 🩺 CareSignal — Voice-based Caregiver Decision Support Module
 *
 * Self-contained module for:
 * - Session state management (vitals, symptoms, conversation history)
 * - JS-layer decision engine (risk evaluation + action triggers)
 * - Watchdog integration for SLA-based urgency scheduling
 * - TTS output via browser SpeechSynthesis
 * - Fallback mock responses if Gemini fails
 */

export interface Medication {
  name: string;
  dosage: string;
  frequency: string;
  duration: string;
}

export interface CareSignalResponse {
  vitals: { bp: string; pulse: number; temperature: string; spo2: string };
  symptoms: string[];
  risk: 'LOW' | 'MEDIUM' | 'HIGH';
  reason: string;
  assessment: string;
  medications: Medication[];
  actions: string[];
  sla: string;
  agentSpeech: string;
}

export interface Hospital {
  name: string;
  distance: string;
  latitude: number;
  longitude: number;
}

export interface HistoryEntry {
  input: string;
  response: CareSignalResponse;
  timestamp: Date;
}

export interface SessionState {
  vitals: Record<string, any>;
  symptoms: string[];
  history: HistoryEntry[];
}

// ─── Session State ────────────────────────────────────────────────────────────

const MAX_HISTORY = 5;

let sessionState: SessionState = {
  vitals: {},
  symptoms: [],
  history: [],
};

export function getSessionState(): SessionState {
  return { ...sessionState };
}

export function updateSession(input: string, response: CareSignalResponse): void {
  // Merge vitals
  sessionState.vitals = {
    ...sessionState.vitals,
    bp: response.vitals.bp !== 'not mentioned' ? response.vitals.bp : sessionState.vitals.bp,
    pulse: response.vitals.pulse > 0 ? response.vitals.pulse : sessionState.vitals.pulse,
    temperature: response.vitals.temperature !== 'not mentioned' ? response.vitals.temperature : sessionState.vitals.temperature,
    spo2: response.vitals.spo2 !== 'not mentioned' ? response.vitals.spo2 : sessionState.vitals.spo2,
  };

  // Merge symptoms (deduplicate)
  const newSymptoms = response.symptoms.filter(s => !sessionState.symptoms.includes(s));
  sessionState.symptoms = [...sessionState.symptoms, ...newSymptoms];

  // Append to history (cap at MAX_HISTORY)
  sessionState.history.push({ input, response, timestamp: new Date() });
  if (sessionState.history.length > MAX_HISTORY) {
    sessionState.history = sessionState.history.slice(-MAX_HISTORY);
  }
}

export function getSessionContext(): {
  vitals: Record<string, any>;
  symptoms: string[];
  history: Array<{ input: string; risk: string }>;
} {
  return {
    vitals: sessionState.vitals,
    symptoms: sessionState.symptoms,
    history: sessionState.history.slice(-3).map(h => ({
      input: h.input,
      risk: h.response.risk,
    })),
  };
}

export function resetSession(): void {
  sessionState = { vitals: {}, symptoms: [], history: [] };
}

// ─── Decision Engine (JS layer — NOT Gemini) ─────────────────────────────────

export type DecisionAction = 'emergency' | 'followup' | 'none';

let followUpTimer: ReturnType<typeof setTimeout> | null = null;

export function evaluateRisk(response: CareSignalResponse): DecisionAction {
  const risk = response.risk?.toUpperCase();

  if (risk === 'HIGH') {
    triggerEmergency(response);
    return 'emergency';
  }

  if (risk === 'MEDIUM') {
    scheduleFollowUp(response);
    return 'followup';
  }

  return 'none';
}

export function triggerEmergency(response: CareSignalResponse): void {
  console.warn('🚨 CareSignal EMERGENCY triggered:', response.reason);
  // Watchdog hook handles actual escalation in a real app
}

export function scheduleFollowUp(response: CareSignalResponse): void {
  console.log('⏰ CareSignal follow-up scheduled:', response.sla);
  if (followUpTimer) clearTimeout(followUpTimer);

  const delayMs = parseSlaToMs(response.sla);
  followUpTimer = setTimeout(() => {
    speakResponse(
      `Follow-up reminder: Previous assessment indicated medium risk. ${response.actions[0] || 'Please monitor the patient.'}`
    );
    console.log('🔔 CareSignal watchdog follow-up fired');
  }, delayMs);
}

export function speakResponse(text: string): void {
  if (typeof window === 'undefined' || !window.speechSynthesis) {
    console.warn('SpeechSynthesis not available');
    return;
  }
  window.speechSynthesis.cancel();
  
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.rate = 0.95;
  utterance.pitch = 1;
  utterance.volume = 1;

  // Add event listeners for visual UI feedback
  utterance.onstart = () => {
    window.dispatchEvent(new CustomEvent('caresignal:speak'));
  };
  
  utterance.onend = () => {
    window.dispatchEvent(new CustomEvent('caresignal:stop'));
  };
  
  utterance.onerror = () => {
    window.dispatchEvent(new CustomEvent('caresignal:stop'));
  };

  const voices = window.speechSynthesis.getVoices();
  const preferred = voices.find(v => v.lang.startsWith('en') && v.name.includes('Google'));
  if (preferred) utterance.voice = preferred;
  
  window.speechSynthesis.speak(utterance);
}

// ─── Fallback Mock ────────────────────────────────────────────────────────────

export function getMockResponse(): CareSignalResponse {
  return {
    vitals: { bp: '120/80', pulse: 72, temperature: '98.6°F', spo2: '98%' },
    symptoms: ['mild headache'],
    risk: 'LOW',
    reason: 'Vitals are within normal range. Minor symptoms reported.',
    assessment: 'Tension-type headache',
    medications: [
      { name: 'Acetaminophen', dosage: '500mg', frequency: 'Every 6 hours as needed', duration: '1-2 days' },
    ],
    actions: [
      'Rest in a quiet, dark room',
      'Ensure adequate hydration',
      'Monitor symptoms for changes'
    ],
    sla: '24 hours',
    agentSpeech: 'Based on the information provided, the risk is low. It appears to be a mild tension headache. I recommend resting in a quiet environment and staying hydrated.',
  };
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function parseSlaToMs(sla: string): number {
  const lower = sla.toLowerCase();
  if (lower.includes('0-5 min') || lower.includes('immediate')) return 60_000;
  if (lower.includes('15 min')) return 120_000;
  if (lower.includes('30 min')) return 180_000;
  if (lower.includes('1 hour') || lower.includes('60 min')) return 300_000;
  if (lower.includes('24 hour')) return 600_000;
  return 300_000;
}
