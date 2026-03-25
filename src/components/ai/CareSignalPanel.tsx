import { useState, useRef, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Mic, MicOff, RefreshCw, Trash2,
  AlertTriangle, Heart, Activity, Clock, ChevronDown,
  Thermometer, Pill, Stethoscope, Wind, Send, MapPin
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { api } from '@/lib/api';
import {
  CareSignalResponse,
  getSessionState,
  getSessionContext,
  updateSession,
  resetSession,
  evaluateRisk,
  speakResponse,
  getMockResponse,
  Hospital,
} from '@/lib/careSignal';

// ─── Speech Recognition Type Shim ────────────────────────────────────────────

interface ISpeechRecognition extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start(): void;
  stop(): void;
  onresult: ((event: any) => void) | null;
  onerror: ((event: any) => void) | null;
  onend: (() => void) | null;
}

function getSpeechRecognition(): ISpeechRecognition | null {
  const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (!SR) return null;
  return new SR() as ISpeechRecognition;
}

// ─── Risk Color Helpers ───────────────────────────────────────────────────────

const RISK_STYLES: Record<string, { bg: string; text: string; border: string; darkBg: string }> = {
  HIGH:   { bg: 'bg-red-50',     text: 'text-red-700',     border: 'border-red-200',     darkBg: 'bg-red-500' },
  MEDIUM: { bg: 'bg-amber-50',   text: 'text-amber-700',   border: 'border-amber-200',   darkBg: 'bg-amber-500' },
  LOW:    { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200', darkBg: 'bg-emerald-500' },
};

// ─── Agent State ──────────────────────────────────────────────────────────────

type AgentState = 'idle' | 'listening' | 'processing' | 'responding';

const STATE_CONFIG: Record<AgentState, { label: string; color: string; pulse: boolean }> = {
  idle:       { label: 'Ready',      color: 'bg-slate-400',    pulse: false },
  listening:  { label: 'Listening',  color: 'bg-emerald-500',  pulse: true },
  processing: { label: 'Analyzing', color: 'bg-amber-500',    pulse: true },
  responding: { label: 'Speaking',  color: 'bg-blue-500',     pulse: true },
};

// ─── Props ────────────────────────────────────────────────────────────────────

interface CareSignalPanelProps {
  embedded?: boolean;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function CareSignalPanel({ embedded = false }: CareSignalPanelProps) {
  const [agentState, setAgentState] = useState<AgentState>('idle');
  const [transcript, setTranscript] = useState('');
  const [textInput, setTextInput] = useState('');
  const [currentResponse, setCurrentResponse] = useState<CareSignalResponse | null>(null);
  const [decisionAction, setDecisionAction] = useState<string>('');
  const [history, setHistory] = useState(getSessionState().history);
  const [hasSpeechSupport, setHasSpeechSupport] = useState(true);
  const [isExpanded, setIsExpanded] = useState(true);
  const [showHistory, setShowHistory] = useState(false);
  const [hospitals, setHospitals] = useState<Hospital[]>([]);
  const [isLoadingHospitals, setIsLoadingHospitals] = useState(false);

  // Refs — these control the listening lifecycle
  const micActiveRef = useRef(false);          // User WANTS mic on
  const recognitionRef = useRef<ISpeechRecognition | null>(null);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastFinalTranscriptRef = useRef('');
  const busyRef = useRef(false);               // TRUE when processing OR speaking — blocks all recognition

  // ─── Recognition restart (safe) ───────────────────────────────────────

  const safeStartRecognition = useCallback(() => {
    // NEVER start recognition if busy (processing or TTS active)
    if (busyRef.current) return;
    if (!micActiveRef.current) return;

    const recognition = getSpeechRecognition();
    if (!recognition) return;

    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    recognition.onresult = (event: any) => {
      // Double-check: reject input if we're busy
      if (busyRef.current) return;

      let finalText = '';
      let interimText = '';
      for (let i = 0; i < event.results.length; i++) {
        if (event.results[i].isFinal) {
          finalText += event.results[i][0].transcript;
        } else {
          interimText += event.results[i][0].transcript;
        }
      }
      setTranscript(finalText || interimText);

      // Silence detection: auto-submit 2.5s after last final result
      if (finalText && finalText !== lastFinalTranscriptRef.current) {
        lastFinalTranscriptRef.current = finalText;
        if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
        silenceTimerRef.current = setTimeout(() => {
          if (micActiveRef.current && !busyRef.current && finalText.trim()) {
            submitInput(finalText.trim());
          }
        }, 2500);
      }
    };

    recognition.onerror = (event: any) => {
      if (event.error === 'no-speech' || event.error === 'aborted') return;
      console.warn('Speech recognition error:', event.error);
    };

    recognition.onend = () => {
      // If busy, do NOT restart — the TTS-end handler will restart for us
      if (busyRef.current) return;
      // If user still wants mic, restart after a delay
      if (micActiveRef.current) {
        setTimeout(() => {
          if (micActiveRef.current && !busyRef.current) {
            safeStartRecognition();
          }
        }, 400);
      } else {
        setAgentState('idle');
      }
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setAgentState('listening');
    } catch { /* already running */ }
  }, []);

  // ─── Init ─────────────────────────────────────────────────────────────

  useEffect(() => {
    const sr = getSpeechRecognition();
    if (!sr) setHasSpeechSupport(false);
    window.speechSynthesis?.getVoices();

    const handleTTSStart = () => {
      busyRef.current = true;
      // Kill any running recognition immediately
      try { recognitionRef.current?.stop(); } catch { /* ok */ }
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
      setAgentState('responding');
    };

    const handleTTSEnd = () => {
      busyRef.current = false;
      setTranscript('');
      lastFinalTranscriptRef.current = '';
      // Resume mic after a generous delay so speakers are fully silent
      if (micActiveRef.current) {
        setTimeout(() => {
          if (micActiveRef.current && !busyRef.current) {
            safeStartRecognition();
          }
        }, 800);
      } else {
        setAgentState('idle');
      }
    };

    window.addEventListener('caresignal:speak', handleTTSStart);
    window.addEventListener('caresignal:stop', handleTTSEnd);

    return () => {
      window.removeEventListener('caresignal:speak', handleTTSStart);
      window.removeEventListener('caresignal:stop', handleTTSEnd);
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    };
  }, [safeStartRecognition]);

  // ─── Mic Toggle ───────────────────────────────────────────────────────

  const toggleMic = useCallback(() => {
    if (micActiveRef.current) {
      // Turn OFF
      micActiveRef.current = false;
      if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
      try { recognitionRef.current?.stop(); } catch { /* ok */ }
      setAgentState('idle');
      setTranscript('');
    } else {
      // Turn ON
      micActiveRef.current = true;
      lastFinalTranscriptRef.current = '';
      setTranscript('');
      safeStartRecognition();
    }
  }, [safeStartRecognition]);

  // ─── Process Input ────────────────────────────────────────────────────

  const submitInput = useCallback(async (inputText: string) => {
    if (!inputText.trim() || busyRef.current) return;

    // IMMEDIATELY block recognition before anything else
    busyRef.current = true;
    if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    try { recognitionRef.current?.stop(); } catch { /* ok */ }

    setAgentState('processing');
    setTranscript('');
    lastFinalTranscriptRef.current = '';
    setDecisionAction('');

    try {
      const context = getSessionContext();
      const result = await api.careSignalAnalyze(inputText, context);

      const response: CareSignalResponse = {
        vitals: {
          bp: result.vitals?.bp || 'not mentioned',
          pulse: result.vitals?.pulse || 0,
          temperature: result.vitals?.temperature || 'not mentioned',
          spo2: result.vitals?.spo2 || 'not mentioned',
        },
        symptoms: result.symptoms || [],
        risk: (['LOW', 'MEDIUM', 'HIGH'].includes(result.risk) ? result.risk : 'MEDIUM') as CareSignalResponse['risk'],
        reason: result.reason || 'Analysis complete',
        assessment: result.assessment || 'Insufficient data',
        medications: result.medications || [],
        actions: result.actions || ['Monitor patient'],
        sla: result.sla || '24 hours',
        agentSpeech: result.agentSpeech || 'Analysis complete. Please review the recommended actions.',
      };

      setCurrentResponse(response);
      updateSession(inputText, response);
      setHistory([...getSessionState().history]);

      const action = evaluateRisk(response);
      setDecisionAction(action);

      // 🚨 Emergency Hospital Lookup
      let finalSpeech = response.agentSpeech;
      if (response.risk === 'HIGH') {
        setIsLoadingHospitals(true);
        try {
          // Fixed city for demo as requested
          const hospitalData = await api.getNearbyHospitals('Pune');
          if (hospitalData.success && hospitalData.hospitals.length > 0) {
            setHospitals(hospitalData.hospitals);
            const nearest = hospitalData.hospitals[0];
            // Append nearest hospital to AI speech for natural transition
            finalSpeech += ` The nearest hospital is ${nearest.name}, which is approximately ${nearest.distance} away.`;
          }
        } catch (err) {
          console.error('Failed to fetch hospitals:', err);
        } finally {
          setIsLoadingHospitals(false);
        }
      } else {
        setHospitals([]);
      }

      // Speak — busyRef stays TRUE during TTS.
      // The caresignal:stop event handler will set busyRef=false and resume mic.
      speakResponse(finalSpeech);

    } catch (error) {
      console.error('CareSignal processing error:', error);
      const mock = getMockResponse();
      setCurrentResponse(mock);
      updateSession(inputText, mock);
      setHistory([...getSessionState().history]);
      setDecisionAction('none');
      speakResponse('Analysis service temporarily unavailable. Showing default assessment.');
    }
  }, []);

  const handleTextSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (textInput.trim()) {
      submitInput(textInput.trim());
      setTextInput('');
    }
  };

  const handleReset = () => {
    busyRef.current = false;
    micActiveRef.current = false;
    try { recognitionRef.current?.stop(); } catch { /* ok */ }
    if (silenceTimerRef.current) clearTimeout(silenceTimerRef.current);
    window.speechSynthesis?.cancel();
    resetSession();
    setCurrentResponse(null);
    setHospitals([]);
    setIsLoadingHospitals(false);
    setTranscript('');
    setTextInput('');
    setDecisionAction('');
    setHistory([]);
    setAgentState('idle');
  };

  const riskStyle = currentResponse ? RISK_STYLES[currentResponse.risk] || RISK_STYLES.LOW : null;
  const stateConfig = STATE_CONFIG[agentState];

  // ─── Render ───────────────────────────────────────────────────────────

  const content = (
    <div className="space-y-4 font-sans text-slate-800">
      {/* ─── Header ──────────────────────────────────────────── */}
      <div className="flex items-center justify-between border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2 cursor-pointer" onClick={() => embedded && setIsExpanded(!isExpanded)}>
          <div className="w-8 h-8 rounded-full bg-blue-100 flex items-center justify-center">
            <Heart className="w-4 h-4 text-blue-600" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-slate-900 leading-tight">CareSignal</h2>
            <p className="text-[10px] text-slate-500 uppercase tracking-widest font-semibold hidden sm:block">AI Healthcare Voice Agent</p>
          </div>
          {embedded && (
            <motion.span animate={{ rotate: isExpanded ? 180 : 0 }} className="ml-2">
              <ChevronDown className="w-4 h-4 text-slate-400" />
            </motion.span>
          )}
        </div>

        <div className="flex items-center gap-3">
          {/* Agent State Badge */}
          <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-full px-3 py-1.5">
            <span className="relative flex h-2.5 w-2.5">
              {stateConfig.pulse && (
                <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${stateConfig.color} opacity-75`} />
              )}
              <span className={`relative inline-flex rounded-full h-2.5 w-2.5 ${stateConfig.color}`} />
            </span>
            <span className="text-xs font-semibold text-slate-600">{stateConfig.label}</span>
          </div>

          <Button variant="ghost" size="icon" onClick={handleReset} title="Clear session" className="h-8 w-8 text-slate-400 hover:text-red-600 hover:bg-red-50">
            <Trash2 className="w-4 h-4" />
          </Button>
        </div>
      </div>

      <AnimatePresence>
        {(!embedded || isExpanded) && (
          <motion.div
            initial={embedded ? { height: 0, opacity: 0 } : false}
            animate={{ height: 'auto', opacity: 1 }}
            exit={embedded ? { height: 0, opacity: 0 } : undefined}
            className="space-y-4 overflow-hidden"
          >
            {/* ─── Voice Input Section ───────────────────────────── */}
            <div className="flex flex-col gap-2">
              <div className="flex justify-between items-center px-1">
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Patient Input</span>
                {agentState === 'listening' && (
                  <span className="text-xs font-medium text-emerald-600 animate-pulse flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-ping" />
                    Listening — speak now
                  </span>
                )}
                {agentState === 'processing' && (
                  <span className="text-xs font-medium text-amber-600 animate-pulse flex items-center gap-1.5">
                    <RefreshCw className="w-3 h-3 animate-spin" /> Analyzing...
                  </span>
                )}
                {agentState === 'responding' && (
                  <span className="text-xs font-medium text-blue-600 animate-pulse flex items-center gap-1.5">
                    🔊 AI Speaking...
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3 bg-white p-2 rounded-2xl border border-slate-200 shadow-sm focus-within:ring-2 focus-within:ring-blue-500/20 focus-within:border-blue-300 transition-all">
                {/* Mic Button */}
                <motion.button
                  whileTap={{ scale: 0.9 }}
                  onClick={toggleMic}
                  disabled={agentState === 'processing' || !hasSpeechSupport}
                  className={`relative w-12 h-12 shrink-0 rounded-xl flex items-center justify-center transition-all duration-300 ${
                    micActiveRef.current
                      ? 'bg-red-500 shadow-md shadow-red-500/20'
                      : 'bg-emerald-500 shadow-md shadow-emerald-500/20 hover:bg-emerald-600'
                  } ${agentState === 'processing' ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
                >
                  {agentState === 'listening' && (
                    <motion.span
                      className="absolute inset-0 rounded-xl border-2 border-emerald-400"
                      animate={{ scale: [1, 1.2, 1], opacity: [0.6, 0, 0.6] }}
                      transition={{ duration: 1.5, repeat: Infinity }}
                    />
                  )}
                  {agentState === 'processing' ? (
                    <RefreshCw className="w-5 h-5 text-white animate-spin" />
                  ) : micActiveRef.current ? (
                    <MicOff className="w-5 h-5 text-white" />
                  ) : (
                    <Mic className="w-5 h-5 text-white" />
                  )}
                </motion.button>

                {/* Text Input */}
                <form onSubmit={handleTextSubmit} className="flex-1 flex gap-2 w-full pr-1">
                  <input
                    type="text"
                    value={agentState === 'listening' ? transcript : textInput}
                    onChange={e => agentState !== 'listening' && setTextInput(e.target.value)}
                    placeholder={
                      agentState === 'listening' ? 'Listening... speak patient symptoms'
                        : agentState === 'processing' ? 'Analyzing patient data...'
                        : agentState === 'responding' ? 'AI is responding...'
                        : 'Type BP 160/95, feeling dizzy, headache...'
                    }
                    disabled={agentState === 'processing' || agentState === 'responding'}
                    readOnly={agentState === 'listening'}
                    className="flex-1 bg-transparent border-none px-2 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-0"
                  />
                  <Button
                    type="submit"
                    disabled={agentState === 'processing' || agentState === 'responding' || !(agentState === 'listening' ? transcript.trim() : textInput.trim())}
                    size="sm"
                    className="rounded-lg bg-blue-600 text-white hover:bg-blue-700 h-10 px-4"
                  >
                    <Send className="w-4 h-4" />
                  </Button>
                </form>
              </div>

              {/* Mic hint */}
              <p className="text-[10px] text-center text-slate-400 px-4">
                {agentState === 'idle' && 'Press the microphone to start a conversation. The agent will listen continuously.'}
                {agentState === 'listening' && 'Speak naturally — input auto-submits after a pause. Mic stays on between turns.'}
                {agentState === 'processing' && 'Analyzing vitals and symptoms with AI...'}
                {agentState === 'responding' && 'AI is speaking. Mic paused to prevent echo. Will resume automatically.'}
              </p>
            </div>

            {/* ─── Voice Visualizer (when speaking) ──────────────── */}
            <AnimatePresence>
              {agentState === 'responding' && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: 'auto', opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  className="bg-slate-50 border border-slate-200 rounded-xl overflow-hidden flex flex-col items-center justify-center py-5"
                >
                  <AnimatedVoiceVisualizer risk={currentResponse?.risk || 'LOW'} />
                  <p className={`text-xs mt-3 animate-pulse font-medium ${riskStyle?.text || 'text-blue-600'}`}>
                    AI Voice Agent speaking...
                  </p>
                </motion.div>
              )}
            </AnimatePresence>

            {/* ─── Conversation Context Log ──────────────────────── */}
            {history.length > 0 && !currentResponse && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 shadow-sm">
                <p className="text-xs font-semibold text-slate-500 mb-2 flex items-center gap-1.5 uppercase tracking-wider">
                  <Clock className="w-3.5 h-3.5" /> Session Context
                </p>
                <div className="space-y-1">
                  {history.slice(-3).map((h, i) => (
                    <div key={i} className="text-xs flex gap-2">
                      <span className="text-slate-400 shrink-0">{h.timestamp.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      <span className="truncate flex-1 text-slate-700">"{h.input}"</span>
                      <span className={`font-semibold shrink-0 ${RISK_STYLES[h.response.risk]?.text}`}>{h.response.risk}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ─── Analysis Dashboard ────────────────────────────── */}
            <AnimatePresence>
              {currentResponse && riskStyle && (
                <motion.div
                  initial={{ opacity: 0, y: 15 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -10 }}
                  className={`rounded-2xl border bg-white ${riskStyle.border} shadow-sm overflow-hidden`}
                >
                  {/* Risk Header */}
                  <div className={`${riskStyle.bg} px-5 py-3.5 flex items-center justify-between border-b ${riskStyle.border}`}>
                    <div className="flex flex-col gap-1 w-full">
                      <div className="flex items-center gap-2">
                        <motion.div
                          animate={currentResponse.risk === 'HIGH' ? { scale: [1, 1.2, 1] } : {}}
                          transition={{ duration: 0.8, repeat: currentResponse.risk === 'HIGH' ? Infinity : 0 }}
                        >
                          <AlertTriangle className={`w-5 h-5 ${riskStyle.text}`} />
                        </motion.div>
                        <span className={`font-bold uppercase tracking-wide ${riskStyle.text}`}>
                          {currentResponse.risk} RISK
                          {currentResponse.risk === 'HIGH' && ' — Emergency Attention Required'}
                        </span>
                      </div>
                      
                      {decisionAction === 'emergency' && (
                        <div className="w-full mt-2 bg-red-100 border border-red-200 text-red-700 px-3 py-2 rounded-lg flex items-center justify-between">
                          <span className="text-xs font-bold flex items-center gap-1.5 animate-pulse">
                            <AlertTriangle className="w-3.5 h-3.5" /> EMERGENCY ALERT TRIGGERED
                          </span>
                          <span className="text-[10px] bg-red-200 px-2 py-0.5 rounded-full font-semibold">Notifying Care Team...</span>
                        </div>
                      )}
                      {decisionAction === 'followup' && (
                        <div className="w-full mt-2 bg-amber-100 border border-amber-200 text-amber-700 px-3 py-1.5 rounded-lg flex items-center justify-between">
                          <span className="text-xs font-bold flex items-center gap-1.5">
                            <Clock className="w-3.5 h-3.5" /> FOLLOW-UP SCHEDULED
                          </span>
                          <span className="text-[10px] bg-amber-200 px-2 py-0.5 rounded-full font-semibold">in {currentResponse.sla}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="p-5 space-y-5 bg-white">
                    {/* Vitals Grid */}
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                      <VitalCard icon={Activity} label="BP" value={currentResponse.vitals.bp} color="text-blue-400" />
                      <VitalCard icon={Heart} label="Pulse" value={currentResponse.vitals.pulse > 0 ? `${currentResponse.vitals.pulse} bpm` : '—'} color="text-pink-400" />
                      <VitalCard icon={Thermometer} label="Temp" value={currentResponse.vitals.temperature !== 'not mentioned' ? currentResponse.vitals.temperature : '—'} color="text-orange-400" />
                      <VitalCard icon={Wind} label="SpO2" value={currentResponse.vitals.spo2 !== 'not mentioned' ? currentResponse.vitals.spo2 : '—'} color="text-cyan-400" />
                    </div>

                    {/* Symptoms */}
                    {currentResponse.symptoms.length > 0 && (
                      <div>
                        <p className="text-xs font-semibold text-slate-500 uppercase tracking-widest mb-2">Symptoms</p>
                        <div className="flex flex-wrap gap-1.5">
                          {currentResponse.symptoms.map((s, i) => (
                            <span key={i} className="px-2.5 py-1 rounded-md text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200">{s}</span>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* AI Assessment & Reasoning */}
                    <div className="grid grid-cols-1 gap-3">
                      <div className="bg-blue-50/50 border border-blue-100 rounded-xl p-4">
                        <div className="flex items-center gap-1.5 mb-1.5">
                          <Stethoscope className="w-4 h-4 text-blue-600" />
                          <p className="text-xs font-bold text-blue-700 uppercase tracking-wider">AI Assessment</p>
                        </div>
                        <p className="text-sm font-semibold text-slate-800">{currentResponse.assessment}</p>
                      </div>
                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-4">
                        <div className="flex items-center gap-1.5 mb-1.5">
                          <Activity className="w-4 h-4 text-slate-500" />
                          <p className="text-xs font-bold text-slate-600 uppercase tracking-wider">Reasoning</p>
                        </div>
                        <p className="text-sm text-slate-700 leading-relaxed italic">{currentResponse.reason}</p>
                      </div>
                    </div>

                    {/* Recommended Actions */}
                    {currentResponse.actions.length > 0 && (
                      <div className="bg-emerald-50/50 border border-emerald-100 rounded-xl p-4">
                        <div className="flex items-center justify-between mb-3">
                          <div className="flex items-center gap-1.5">
                            <Activity className="w-4 h-4 text-emerald-600" />
                            <p className="text-xs font-bold text-emerald-700 uppercase tracking-wider">Recommended Actions</p>
                          </div>
                          <div className="flex items-center gap-1 text-[10px] font-semibold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">
                            <Clock className="w-3 h-3" /> SLA: {currentResponse.sla}
                          </div>
                        </div>
                        <ul className="space-y-2">
                          {currentResponse.actions.map((act, i) => (
                            <li key={i} className="flex items-start gap-2.5 text-sm bg-white p-2.5 rounded-lg border border-emerald-100 shadow-sm text-slate-700">
                              <span className="w-5 h-5 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center text-xs font-bold shrink-0 mt-0.5">{i + 1}</span>
                              <span className="font-medium">{act}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* 🏥 Nearby Medical Facilities (Emergency Response Layer) */}
                    {currentResponse.risk === 'HIGH' && (
                      <motion.div
                        initial={{ opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        className="bg-red-50 border border-red-100 rounded-xl p-4"
                      >
                        <div className="flex items-center justify-between mb-3">
                          <div className="flex items-center gap-1.5 text-red-700">
                            <MapPin className="w-4 h-4" />
                            <p className="text-xs font-bold uppercase tracking-wider">Nearby Medical Facilities</p>
                          </div>
                          {isLoadingHospitals && (
                            <RefreshCw className="w-3 h-3 text-red-500 animate-spin" />
                          )}
                        </div>

                        {hospitals.length > 0 ? (
                          <div className="space-y-2">
                            {hospitals.slice(0, 3).map((h, i) => (
                              <div key={i} className="flex items-center justify-between bg-white/60 p-2.5 rounded-lg border border-red-100 shadow-sm">
                                <div className="flex items-center gap-2">
                                  <div className="w-6 h-6 rounded-full bg-red-100 flex items-center justify-center text-[10px] font-bold text-red-700">
                                    {i + 1}
                                  </div>
                                  <span className="text-sm font-semibold text-slate-800">{h.name}</span>
                                </div>
                                <span className="text-xs font-bold text-red-600 bg-red-100 px-2 py-0.5 rounded-full">{h.distance}</span>
                              </div>
                            ))}
                          </div>
                        ) : !isLoadingHospitals ? (
                          <p className="text-xs text-red-600 italic">Unable to fetch nearby hospitals. Please contact emergency services immediately.</p>
                        ) : (
                          <div className="py-4 flex justify-center">
                            <RefreshCw className="w-5 h-5 text-red-400 animate-spin" />
                          </div>
                        )}
                      </motion.div>
                    )}

                    {/* Medications */}
                    {currentResponse.medications && currentResponse.medications.length > 0 && (
                      <div className="bg-amber-50/50 border border-amber-100 rounded-xl p-4">
                        <div className="flex items-center gap-1.5 mb-3">
                          <Pill className="w-4 h-4 text-amber-600" />
                          <p className="text-xs font-bold text-amber-700 uppercase tracking-wider">Medication Integration</p>
                        </div>
                        <div className="rounded-lg border border-amber-200 overflow-hidden bg-white">
                          <table className="w-full text-sm">
                            <thead>
                              <tr className="bg-amber-50/50 text-xs text-amber-800 border-b border-amber-100">
                                <th className="text-left px-3 py-2.5 font-semibold">Medication</th>
                                <th className="text-left px-3 py-2.5 font-semibold">Dosage</th>
                                <th className="text-left px-3 py-2.5 font-semibold hidden sm:table-cell">Frequency</th>
                              </tr>
                            </thead>
                            <tbody>
                              {currentResponse.medications.map((med, i) => (
                                <tr key={i} className="border-t border-amber-100 text-slate-700">
                                  <td className="px-3 py-2.5 font-semibold">{med.name}</td>
                                  <td className="px-3 py-2.5">{med.dosage}</td>
                                  <td className="px-3 py-2.5 hidden sm:table-cell">{med.frequency}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* ─── Session History ────────────────────────────────── */}
            {history.length > 1 && (
              <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-sm">
                <button
                  onClick={() => setShowHistory(!showHistory)}
                  className="w-full flex items-center justify-between px-4 py-3 text-sm font-semibold text-slate-600 hover:text-slate-900 transition-colors"
                >
                  <span>Conversation Log ({history.length} turns)</span>
                  <motion.span animate={{ rotate: showHistory ? 180 : 0 }}>
                    <ChevronDown className="w-4 h-4" />
                  </motion.span>
                </button>
                <AnimatePresence>
                  {showHistory && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      className="border-t border-slate-100"
                    >
                      <div className="max-h-48 overflow-y-auto p-3 space-y-2">
                        {history.map((entry, i) => {
                          const style = RISK_STYLES[entry.response.risk] || RISK_STYLES.LOW;
                          return (
                            <div key={i} className={`rounded-lg p-3 border ${style.border} ${style.bg} text-xs`}>
                              <div className="flex items-center justify-between mb-1.5">
                                <span className={`font-bold ${style.text}`}>{entry.response.risk}</span>
                                <span className="text-slate-500 font-medium">{entry.timestamp.toLocaleTimeString()}</span>
                              </div>
                              <p className="text-slate-600 italic mb-1">Patient: "{entry.input}"</p>
                              <p className="font-semibold text-slate-800">{entry.response.assessment}</p>
                            </div>
                          );
                        })}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );

  if (embedded) {
    return (
      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-4 md:p-6 font-sans w-full">
        {content}
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-8 font-sans selection:bg-blue-100">
      <div className="max-w-3xl mx-auto bg-white rounded-3xl shadow-xl border border-slate-200 p-6 md:p-8">
        {content}
      </div>
    </div>
  );
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function AnimatedVoiceVisualizer({ risk }: { risk: string }) {
  const bars = Array.from({ length: 9 });
  const baseColor = risk === 'HIGH' ? 'bg-red-500' : risk === 'MEDIUM' ? 'bg-amber-500' : 'bg-blue-500';

  return (
    <div className="flex items-center justify-center gap-1.5 h-10">
      {bars.map((_, i) => {
        const maxH = i === 4 ? 36 : i === 3 || i === 5 ? 28 : i === 2 || i === 6 ? 20 : i === 1 || i === 7 ? 14 : 8;
        const minH = maxH * 0.3;
        const duration = 0.5 + (i % 3) * 0.2;
        return (
          <motion.div
            key={i}
            animate={{ height: [minH, maxH, minH] }}
            transition={{ duration, repeat: Infinity, ease: 'easeInOut', delay: i * 0.1 }}
            className={`w-1.5 rounded-full ${baseColor}`}
            style={{ height: minH }}
          />
        );
      })}
    </div>
  );
}

function VitalCard({ icon: Icon, label, value, color }: { icon: any; label: string; value: string; color: string }) {
  const bgColors: Record<string, string> = {
    'text-blue-400': 'bg-blue-50 text-blue-700',
    'text-pink-400': 'bg-pink-50 text-pink-700',
    'text-orange-400': 'bg-orange-50 text-orange-700',
    'text-cyan-400': 'bg-cyan-50 text-cyan-700',
  };
  const iconColors: Record<string, string> = {
    'text-blue-400': 'text-blue-500',
    'text-pink-400': 'text-pink-500',
    'text-orange-400': 'text-orange-500',
    'text-cyan-400': 'text-cyan-500',
  };

  return (
    <div className={`flex items-center gap-2 ${bgColors[color] || 'bg-slate-50 text-slate-700'} border border-white/40 shadow-sm rounded-xl p-3`}>
      <Icon className={`w-4 h-4 ${iconColors[color] || 'text-slate-500'}`} />
      <div>
        <p className="text-[10px] uppercase font-bold opacity-70 leading-none">{label}</p>
        <p className="font-bold text-xs mt-0.5">{value}</p>
      </div>
    </div>
  );
}
