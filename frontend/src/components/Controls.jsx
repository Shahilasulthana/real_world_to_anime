import React from 'react'
import { Video, VideoOff, Sparkles, Square, RefreshCw } from 'lucide-react'

export default function Controls({
  isCameraActive,
  isTransforming,
  isConnecting,
  backendReady,
  facingMode,
  onStartCamera,
  onStopCamera,
  onToggleFacingMode,
  onStartTransform,
  onStopTransform,
}) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      {!isCameraActive ? (
        <button
          type="button"
          onClick={onStartCamera}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 font-semibold text-sm transition-colors shadow-lg shadow-sky-500/20"
        >
          <Video className="w-4 h-4" />
          Start Camera
        </button>
      ) : (
        <button
          type="button"
          onClick={onStopCamera}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-sm border border-slate-700 transition-colors"
        >
          <VideoOff className="w-4 h-4 text-rose-400" />
          Stop Camera
        </button>
      )}

      <button
        type="button"
        onClick={onToggleFacingMode}
        title="Switch between front webcam and rear mobile camera"
        className="inline-flex items-center gap-2 px-3.5 py-2.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 text-slate-300 font-medium text-sm border border-slate-700/80 transition-colors"
      >
        <RefreshCw className="w-4 h-4" />
        <span>{facingMode === 'environment' ? 'Rear Camera' : 'Front Camera'}</span>
      </button>

      {!isTransforming ? (
        <button
          type="button"
          onClick={onStartTransform}
          disabled={!isCameraActive || !backendReady || isConnecting}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-400 disabled:bg-slate-800 disabled:text-slate-500 disabled:cursor-not-allowed text-white font-semibold text-sm transition-colors shadow-lg shadow-indigo-500/25"
        >
          <Sparkles className="w-4 h-4" />
          {isConnecting ? 'Connecting...' : 'Start Anime Transformation'}
        </button>
      ) : (
        <button
          type="button"
          onClick={onStopTransform}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-rose-500/90 hover:bg-rose-500 text-white font-semibold text-sm transition-colors shadow-lg shadow-rose-500/20"
        >
          <Square className="w-4 h-4 fill-current" />
          Stop Anime Transformation
        </button>
      )}
    </div>
  )
}
