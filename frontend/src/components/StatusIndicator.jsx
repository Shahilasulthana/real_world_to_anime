import React from 'react'
import { Activity, Cpu, Wifi, WifiOff, RefreshCw } from 'lucide-react'

export default function StatusIndicator({
  backendStatus,
  wsStatus,
  activeProvider,
  fps,
  latencyMs,
  onRetryHealth,
}) {
  const isBackendOk = backendStatus === 'ok'
  const isWsConnected = wsStatus === 'connected'

  return (
    <div className="flex flex-wrap items-center gap-2.5 text-xs">
      <div
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border ${
          isBackendOk
            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
            : backendStatus === 'checking'
            ? 'bg-amber-500/10 border-amber-500/30 text-amber-300'
            : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
        }`}
      >
        <Activity className="w-3.5 h-3.5" />
        <span>
          {isBackendOk
            ? 'Model Ready'
            : backendStatus === 'checking'
            ? 'Checking Backend...'
            : 'Backend Unavailable'}
        </span>
        {!isBackendOk && backendStatus !== 'checking' && (
          <button
            type="button"
            onClick={onRetryHealth}
            className="ml-1 hover:text-white"
            title="Retry connection"
          >
            <RefreshCw className="w-3 h-3" />
          </button>
        )}
      </div>

      <div
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border ${
          isWsConnected
            ? 'bg-indigo-500/10 border-indigo-500/30 text-indigo-300'
            : 'bg-slate-800/80 border-slate-700 text-slate-400'
        }`}
      >
        {isWsConnected ? (
          <Wifi className="w-3.5 h-3.5" />
        ) : (
          <WifiOff className="w-3.5 h-3.5" />
        )}
        <span>
          {wsStatus === 'connected'
            ? 'WebSocket Live'
            : wsStatus === 'connecting'
            ? 'Connecting...'
            : 'WebSocket Idle'}
        </span>
      </div>

      {activeProvider && (
        <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-800/80 border border-slate-700 text-slate-300">
          <Cpu className="w-3.5 h-3.5 text-sky-400" />
          <span>{activeProvider.replace('ExecutionProvider', '')}</span>
        </div>
      )}

      {isWsConnected && (
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-800/80 border border-slate-700 text-slate-200 font-mono">
          <span>{fps.toFixed(1)} FPS</span>
          {latencyMs > 0 && <span className="text-slate-400">({Math.round(latencyMs)} ms)</span>}
        </div>
      )}
    </div>
  )
}
