import React from 'react'
import { Video, VideoOff } from 'lucide-react'

export default function Camera({
  videoRef,
  isCameraActive,
  resolution,
  facingMode,
  error,
}) {
  return (
    <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/70 overflow-hidden shadow-xl">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800/80 bg-slate-900/90">
        <div className="flex items-center gap-2">
          <Video className="w-4 h-4 text-sky-400" />
          <h2 className="text-sm font-semibold tracking-wide text-slate-200">
            Original Camera Feed
          </h2>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-400">
          {isCameraActive && resolution.width > 0 && (
            <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono">
              {resolution.width}×{resolution.height}
            </span>
          )}
          <span
            className={`px-2 py-0.5 rounded-full font-medium ${
              isCameraActive
                ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                : 'bg-slate-800 text-slate-400'
            }`}
          >
            {isCameraActive ? (facingMode === 'environment' ? 'REAR' : 'LIVE') : 'OFFLINE'}
          </span>
        </div>
      </div>

      <div className="relative aspect-video w-full bg-slate-950 flex items-center justify-center overflow-hidden">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`w-full h-full object-contain transition-opacity duration-300 ${
            isCameraActive ? 'opacity-100' : 'opacity-0 pointer-events-none absolute'
          }`}
        />

        {!isCameraActive && (
          <div className="flex flex-col items-center justify-center text-center p-6 max-w-sm">
            <div className="w-12 h-12 rounded-full bg-slate-800/80 flex items-center justify-center mb-3">
              <VideoOff className="w-6 h-6 text-slate-400" />
            </div>
            <p className="text-sm font-medium text-slate-300">
              {error ? 'Camera Unavailable' : 'Camera is Off'}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              {error || 'Click "Start Camera" above to enable your webcam or mobile camera.'}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
