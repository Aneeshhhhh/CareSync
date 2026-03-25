import { Hospital } from './careSignal';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
    ...options,
  });

  if (!res.ok) {
    const message = await res.text().catch(() => res.statusText);
    throw new Error(message || `Request failed with ${res.status}`);
  }

  return res.json() as Promise<T>;
}

export const api = {
  // 🩺 CareSync (CareSignal): Voice-based caregiver decision support
  careSignalAnalyze: (text: string, context?: { vitals: Record<string, any>; symptoms: string[]; history: Array<{ input: string; risk: string }> }) =>
    request<{
      success: boolean;
      vitals: { bp: string; pulse: number; temperature: string; spo2: string };
      symptoms: string[];
      risk: 'LOW' | 'MEDIUM' | 'HIGH';
      reason: string;
      assessment: string;
      medications: Array<{ name: string; dosage: string; frequency: string; duration: string }>;
      actions: string[];
      sla: string;
      agentSpeech: string;
    }>('/ai/care-signal', {
      method: 'POST',
      body: JSON.stringify({ text, context }),
    }),

  getNearbyHospitals: (city: string) =>
    request<{
      success: boolean;
      city: string;
      hospitals: Hospital[];
    }>(`/hospitals?city=${encodeURIComponent(city)}`),
};


