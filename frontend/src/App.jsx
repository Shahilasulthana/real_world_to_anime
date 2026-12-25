import React, { useState, useRef, useEffect, useCallback } from 'react'
import { AlertTriangle, Sparkles } from 'lucide-react'
import Camera from './components/Camera'
import AnimePreview from './components/AnimePreview'
import Controls from './components/Controls'
import StyleSelector from './components/StyleSelector'
import StatusIndicator from './components/StatusIndicator'

const API_URL = (import.meta.env.VITE_API_URL || 'http://localhost:8000').replace(/\/$/, '')
const WS_URL =
  import.meta.env.VITE_WS_URL ||
  `${API_URL.replace(/^http/, 'ws')}/ws/transform`

const CAPTURE_MAX_WIDTH = 640
const CAPTURE_JPEG_QUALITY = 0.82
const FALLBACK_STYLES = [
  { id: 'hayao', name: 'Hayao (Studio Ghibli)', available: true },
]

function mapCameraError(err) {
  if (!window.isSecureContext && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
    return 'Camera access requires HTTPS (or localhost). Please open this site over HTTPS.'
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return 'Your browser does not support camera access via MediaDevices API.'
  }
  switch (err?.name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Camera permission was denied. Please allow camera access in your browser settings and try again.'
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No camera device was found on this device.'
    case 'NotReadableError':
    case 'TrackStartError':
      return 'Camera is currently in use by another application.'
    case 'OverconstrainedError':
      return 'Requested camera mode (front/rear) is not available on this device.'
    default:
      return err?.message || 'Failed to access the camera.'
  }
}

export default function App() {
  const videoRef = useRef(null)
  const previewCanvasRef = useRef(null)
  const captureCanvasRef = useRef(null)
  const streamRef = useRef(null)
  const wsRef = useRef(null)
  const rafRef = useRef(null)
  const isTransformingRef = useRef(false)
  const inFlightRef = useRef(0)
  const lastSendTimeRef = useRef(0)
  const fpsWindowRef = useRef([])

  const [isCameraActive, setIsCameraActive] = useState(false)
  const [facingMode, setFacingMode] = useState('user')
  const [resolution, setResolution] = useState({ width: 0, height: 0 })
  const [cameraError, setCameraError] = useState('')

  const [backendStatus, setBackendStatus] = useState('checking') // checking | ok | error
  const [backendError, setBackendError] = useState('')
  const [styles, setStyles] = useState(FALLBACK_STYLES)
  const [selectedStyle, setSelectedStyle] = useState('hayao')
  const [maxEdge, setMaxEdge] = useState(384)
  const [activeProvider, setActiveProvider] = useState('')

  const [wsStatus, setWsStatus] = useState('disconnected') // disconnected | connecting | connected
  const [isTransforming, setIsTransforming] = useState(false)
  const [hasFirstFrame, setHasFirstFrame] = useState(false)
  const [fps, setFps] = useState(0)
  const [latencyMs, setLatencyMs] = useState(0)
  const [appError, setAppError] = useState('')

  const checkHealth = useCallback(async () => {
    setBackendStatus('checking')
    setBackendError('')
    try {
      const resp = await fetch(`${API_URL}/health`)
      const data = await resp.json()
      if (!resp.ok || !data.model_loaded) {
        setBackendStatus('error')
        const msg =
          data?.errors && Object.values(data.errors).length > 0
            ? Object.values(data.errors).join('; ')
            : 'Pretrained AnimeGANv3 model is not loaded on the backend.'
        setBackendError(msg)
        return
      }
      setBackendStatus('ok')
      if (Array.isArray(data.available_styles) && data.available_styles.length > 0) {
        setStyles(data.available_styles)
      }
      const provider = data.active_providers?.[selectedStyle] || Object.values(data.active_providers || {})[0] || ''
      setActiveProvider(provider)
    } catch {
      setBackendStatus('error')
      setBackendError(
        `Cannot reach backend server at ${API_URL}. Ensure the FastAPI server is running.`
      )
    }
  }, [selectedStyle])

  useEffect(() => {
    checkHealth()
  }, [checkHealth])

  const stopTransform = useCallback(() => {
    isTransformingRef.current = false
    setIsTransforming(false)
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    inFlightRef.current = 0
    if (wsRef.current) {
      wsRef.current.onclose = null
      wsRef.current.onerror = null
      wsRef.current.onmessage = null
      wsRef.current.close()
      wsRef.current = null
    }
    setWsStatus('disconnected')
    setFps(0)
    setLatencyMs(0)
    fpsWindowRef.current = []
  }, [])

  const stopCamera = useCallback(() => {
    stopTransform()
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null
    }
    setIsCameraActive(false)
    setResolution({ width: 0, height: 0 })
    setHasFirstFrame(false)
  }, [stopTransform])

  const startCamera = useCallback(
    async (targetFacing = facingMode) => {
      setCameraError('')
      setAppError('')

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop())
        streamRef.current = null
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        const msg = mapCameraError(null)
        setCameraError(msg)
        return
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: targetFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        })
        streamRef.current = stream
        const video = videoRef.current
        if (video) {
          video.srcObject = stream
          await video.play()
          setResolution({
            width: video.videoWidth || 640,
            height: video.videoHeight || 480,
          })
        }
        setIsCameraActive(true)
      } catch (err) {
        setCameraError(mapCameraError(err))
        setIsCameraActive(false)
      }
    },
    [facingMode]
  )

  const handleToggleFacingMode = async () => {
    const next = facingMode === 'user' ? 'environment' : 'user'
    setFacingMode(next)
    if (isCameraActive) {
      await startCamera(next)
    }
  }

  const sendFrameIfReady = useCallback(() => {
    if (!isTransformingRef.current) return

    const ws = wsRef.current
    const video = videoRef.current
    if (!ws || ws.readyState !== WebSocket.OPEN || !video || video.readyState < 2) {
      rafRef.current = requestAnimationFrame(sendFrameIfReady)
      return
    }

    // Keep at most 1 frame in flight so outdated frames never accumulate.
    if (inFlightRef.current >= 1 || ws.bufferedAmount > 256 * 1024) {
      rafRef.current = requestAnimationFrame(sendFrameIfReady)
      return
    }

    const vw = video.videoWidth
    const vh = video.videoHeight
    if (!vw || !vh) {
      rafRef.current = requestAnimationFrame(sendFrameIfReady)
      return
    }

    if (!captureCanvasRef.current) {
      captureCanvasRef.current = document.createElement('canvas')
    }
    const captureCanvas = captureCanvasRef.current
    const scale = vw > CAPTURE_MAX_WIDTH ? CAPTURE_MAX_WIDTH / vw : 1
    const targetW = Math.round(vw * scale)
    const targetH = Math.round(vh * scale)

    if (captureCanvas.width !== targetW || captureCanvas.height !== targetH) {
      captureCanvas.width = targetW
      captureCanvas.height = targetH
    }

    const ctx = captureCanvas.getContext('2d')
    ctx.drawImage(video, 0, 0, targetW, targetH)

    inFlightRef.current += 1
    lastSendTimeRef.current = performance.now()

    captureCanvas.toBlob(
      (blob) => {
        if (!blob || !isTransformingRef.current || ws.readyState !== WebSocket.OPEN) {
          inFlightRef.current = Math.max(0, inFlightRef.current - 1)
          return
        }
        ws.send(blob)
      },
      'image/jpeg',
      CAPTURE_JPEG_QUALITY
    )

    rafRef.current = requestAnimationFrame(sendFrameIfReady)
  }, [])

  const startTransform = useCallback(() => {
    if (!isCameraActive) {
      setAppError('Please start your camera before starting anime transformation.')
      return
    }
    if (backendStatus !== 'ok') {
      setAppError('Backend server or AnimeGANv3 model is not ready.')
      return
    }

    stopTransform()
    setAppError('')
    setWsStatus('connecting')

    const ws = new WebSocket(WS_URL)
    ws.binaryType = 'blob'
    wsRef.current = ws

    ws.onopen = () => {
      setWsStatus('connected')
      isTransformingRef.current = true
      setIsTransforming(true)
      ws.send(
        JSON.stringify({
          type: 'config',
          style: selectedStyle,
          max_edge: maxEdge,
        })
      )
      rafRef.current = requestAnimationFrame(sendFrameIfReady)
    }

    ws.onmessage = async (event) => {
      if (typeof event.data === 'string') {
        try {
          const msg = JSON.parse(event.data)
          if (msg.type === 'error') {
            inFlightRef.current = Math.max(0, inFlightRef.current - 1)
            setAppError(msg.message || 'Server reported an error.')
          }
        } catch {
          // ignore malformed control message
        }
        return
      }

      inFlightRef.current = Math.max(0, inFlightRef.current - 1)
      const now = performance.now()
      if (lastSendTimeRef.current > 0) {
        setLatencyMs(now - lastSendTimeRef.current)
      }

      fpsWindowRef.current.push(now)
      fpsWindowRef.current = fpsWindowRef.current.filter((t) => now - t <= 2000)
      if (fpsWindowRef.current.length >= 2) {
        const span =
          (fpsWindowRef.current[fpsWindowRef.current.length - 1] -
            fpsWindowRef.current[0]) /
          1000
        if (span > 0) {
          setFps((fpsWindowRef.current.length - 1) / span)
        }
      }

      try {
        const bitmap = await createImageBitmap(event.data)
        const canvas = previewCanvasRef.current
        if (canvas) {
          if (canvas.width !== bitmap.width || canvas.height !== bitmap.height) {
            canvas.width = bitmap.width
            canvas.height = bitmap.height
          }
          const ctx = canvas.getContext('2d')
          ctx.drawImage(bitmap, 0, 0)
          setHasFirstFrame(true)
        }
        bitmap.close()
      } catch {
        setAppError('Failed to render transformed frame.')
      }
    }

    ws.onerror = () => {
      setAppError('WebSocket connection error. Check that the backend server is running.')
    }

    ws.onclose = () => {
      if (isTransformingRef.current) {
        setAppError('WebSocket connection closed unexpectedly.')
      }
      stopTransform()
    }
  }, [
    isCameraActive,
    backendStatus,
    selectedStyle,
    maxEdge,
    stopTransform,
    sendFrameIfReady,
  ])

  // Send live config updates when style or resolution changes mid-stream
  useEffect(() => {
    const ws = wsRef.current
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(
        JSON.stringify({
          type: 'config',
          style: selectedStyle,
          max_edge: maxEdge,
        })
      )
    }
  }, [selectedStyle, maxEdge])

  // Ensure camera & WebSocket are stopped cleanly on unmount or tab close
  useEffect(() => {
    const handleUnload = () => stopCamera()
    window.addEventListener('beforeunload', handleUnload)
    return () => {
      window.removeEventListener('beforeunload', handleUnload)
      stopCamera()
    }
  }, [stopCamera])

  const activeStyleObj = styles.find((s) => s.id === selectedStyle)
  const displayError = appError || cameraError || backendError

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur sticky top-0 z-20">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-indigo-500 to-sky-500 flex items-center justify-center shadow-lg shadow-indigo-500/25">
                <Sparkles className="w-4 h-4 text-white" />
              </div>
              <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                Real-Time Anime World
              </h1>
            </div>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              Transform your live webcam or mobile camera surroundings into anime in real time with AnimeGANv3.
            </p>
          </div>

          <StatusIndicator
            backendStatus={backendStatus}
            wsStatus={wsStatus}
            activeProvider={activeProvider}
            fps={fps}
            latencyMs={latencyMs}
            onRetryHealth={checkHealth}
          />
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 flex flex-col gap-6">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <Controls
            isCameraActive={isCameraActive}
            isTransforming={isTransforming}
            isConnecting={wsStatus === 'connecting'}
            backendReady={backendStatus === 'ok'}
            facingMode={facingMode}
            onStartCamera={() => startCamera(facingMode)}
            onStopCamera={stopCamera}
            onToggleFacingMode={handleToggleFacingMode}
            onStartTransform={startTransform}
            onStopTransform={stopTransform}
          />

          <StyleSelector
            styles={styles}
            selectedStyle={selectedStyle}
            onSelectStyle={setSelectedStyle}
            maxEdge={maxEdge}
            onChangeMaxEdge={setMaxEdge}
          />
        </section>

        {displayError && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
          >
            <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <div className="flex-1">{displayError}</div>
          </div>
        )}

        <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Camera
            videoRef={videoRef}
            isCameraActive={isCameraActive}
            resolution={resolution}
            facingMode={facingMode}
            error={cameraError}
          />

          <AnimePreview
            canvasRef={previewCanvasRef}
            isTransforming={isTransforming}
            isConnecting={wsStatus === 'connecting'}
            hasFirstFrame={hasFirstFrame}
            fps={fps}
            latencyMs={latencyMs}
            activeStyleName={activeStyleObj?.name}
          />
        </section>
      </main>
    </div>
  )
}
