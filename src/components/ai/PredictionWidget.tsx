import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Lightbulb, TrendingUp, AlertTriangle, Calendar, Loader2, Sparkles, RefreshCw, Clock } from 'lucide-react';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/contexts/AuthContext';

type Prediction = {
  area: string;
  issueType: string;
  probability: number;
  suggestedPreventiveAction: string;
  estimatedTimeframe: string;
};

type CachedForecast = {
  predictions: Prediction[];
  generatedAt: string; // ISO timestamp
};

const STORAGE_KEY_PREFIX = 'sentinel_forecast_';

export function PredictionWidget() {
  const { userProfile } = useAuth();
  const [predictions, setPredictions] = useState<Prediction[] | null>(null);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const storageKey = userProfile?.uid ? `${STORAGE_KEY_PREFIX}${userProfile.uid}` : null;

  // Load cached predictions on mount
  useEffect(() => {
    if (!storageKey) return;

    try {
      const cached = localStorage.getItem(storageKey);
      if (cached) {
        const parsed: CachedForecast = JSON.parse(cached);
        setPredictions(parsed.predictions);
        setGeneratedAt(parsed.generatedAt);
      }
    } catch (err) {
      console.error('Failed to load cached forecast:', err);
    }
  }, [storageKey]);

  const fetchPredictions = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getPredictions();
      if (res.success && res.predictions) {
        const now = new Date().toISOString();
        setPredictions(res.predictions);
        setGeneratedAt(now);

        // Save to localStorage for persistence
        if (storageKey) {
          const toCache: CachedForecast = {
            predictions: res.predictions,
            generatedAt: now,
          };
          localStorage.setItem(storageKey, JSON.stringify(toCache));
        }
      } else {
        setError('Failed to generate forecast');
      }
    } catch (err) {
      console.error('Failed to load predictions', err);
      setError('AI service unavailable');
    } finally {
      setLoading(false);
    }
  };

  const formatGeneratedTime = (isoString: string) => {
    const date = new Date(isoString);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString();
  };

  // Initial state - show button to generate
  if (!predictions && !loading) {
    return (
      <div className="space-y-4">
        <div className="text-center py-8">
          <div className="w-16 h-16 rounded-2xl bg-orange-500/10 flex items-center justify-center mx-auto mb-4">
            <Sparkles className="w-8 h-8 text-orange-500" />
          </div>
          <h3 className="font-semibold text-lg mb-2">Priority Analysis</h3>
          <p className="text-sm text-muted-foreground mb-6 max-w-xs mx-auto">
            Analyze the top 3 pending complaints and get AI-powered priority insights and action recommendations.
          </p>
          <Button
            onClick={fetchPredictions}
            className="bg-orange-500 hover:bg-orange-600 text-white"
          >
            <Sparkles className="w-4 h-4 mr-2" />
            Generate Forecast
          </Button>
          {error && (
            <p className="text-xs text-destructive mt-3">{error}</p>
          )}
        </div>
      </div>
    );
  }

  // Loading state
  if (loading) {
    return (
      <div className="py-12 text-center">
        <Loader2 className="w-8 h-8 animate-spin mx-auto text-orange-500 mb-3" />
        <p className="text-sm text-muted-foreground">Analyzing historical data...</p>
        <p className="text-xs text-muted-foreground mt-1">This may take a few seconds</p>
      </div>
    );
  }

  // No predictions
  if (predictions && predictions.length === 0) {
    return (
      <div className="text-center py-8">
        <p className="text-muted-foreground mb-4">No predictions available</p>
        <Button variant="outline" size="sm" onClick={fetchPredictions}>
          <RefreshCw className="w-4 h-4 mr-2" />
          Try Again
        </Button>
      </div>
    );
  }

  // Show predictions
  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-orange-500/10 flex items-center justify-center">
            <TrendingUp className="w-4 h-4 text-orange-500" />
          </div>
          <div>
            <h3 className="font-semibold text-orange-500">Priority Analysis</h3>
            {generatedAt && (
              <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                <Clock className="w-3 h-3" />
                Generated {formatGeneratedTime(generatedAt)}
              </p>
            )}
          </div>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={fetchPredictions}
          disabled={loading}
          className="text-xs text-muted-foreground hover:text-orange-500"
        >
          <RefreshCw className={`w-3 h-3 mr-1 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      <div className="space-y-3">
        {predictions!.map((pred, idx) => (
          <motion.div
            key={idx}
            initial={{ opacity: 0, x: -10 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ delay: idx * 0.1 }}
            className="p-3 rounded-xl bg-orange-500/5 border border-orange-500/10 hover:border-orange-500/30 transition-colors"
          >
            <div className="flex justify-between items-start mb-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-orange-500" />
                <span className="font-semibold text-sm">{pred.issueType} Risk in {pred.area}</span>
              </div>
              <span className="text-xs px-2 py-0.5 rounded-full bg-orange-500/20 text-orange-400 font-mono">
                {(pred.probability * 100).toFixed(0)}% Prob
              </span>
            </div>

            <div className="h-1.5 w-full bg-orange-500/10 rounded-full overflow-hidden mb-2">
              <div className="h-full bg-gradient-to-r from-orange-400 to-red-500" style={{ width: `${pred.probability * 100}%` }} />
            </div>

            <div className="flex items-start gap-2 text-xs text-muted-foreground mt-2">
              <Lightbulb className="w-3 h-3 text-yellow-500 mt-0.5" />
              <span>Action: {pred.suggestedPreventiveAction}</span>
            </div>
            <div className="flex items-start gap-2 text-xs text-muted-foreground mt-1">
              <Calendar className="w-3 h-3 text-white/50 mt-0.5" />
              <span>Expected: {pred.estimatedTimeframe}</span>
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
}
