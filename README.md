# Real-Time Anime World

A full-stack web application that captures your live webcam or mobile camera feed and transforms your real-world surroundings into anime style in real time using the pretrained **AnimeGANv3** ONNX model.

---

## Architecture Overview

```
Browser Camera (MediaDevices API)
  └─> HTML5 <video> + Canvas Frame Capture (throttled, max 1 frame in flight)
        └─> WebSocket (binary JPEG frames + JSON config)
              └─> FastAPI Backend (/ws/transform)
                    └─> OpenCV Decode & Aspect-Preserving Resize (multiple of 8)
                          └─> ONNX Runtime (AnimeGANv3_Hayao_36.onnx, NHWC [-1, 1])
                                └─> OpenCV Postprocess & JPEG Encode
                                      └─> WebSocket Binary Response
                                            └─> HTML5 <canvas> Anime Preview
```

### Key Design Decisions
- **Single Model Load at Startup**: `AnimeModelManager` loads the ONNX session once during FastAPI's `lifespan` startup and reuses it across all WebSocket connections.
- **Official Preprocessing & Postprocessing**: Reuses the exact AnimeGANv3 pipeline from `AnimeGANv3/deploy/test_by_onnx.py` (RGB conversion, `[-1.0, 1.0]` normalization, NHWC `[1, H, W, 3]` tensor layout, dimensions aligned to multiples of 8 with minimum 256px, and resizing back to the exact original aspect ratio).
- **Zero-Backlog Frame Throttling**: The frontend keeps at most **1 frame in flight** (`inFlightRef`), discarding intermediate camera frames while inference is running so latency never snowballs.
- **Binary WebSocket Frames**: Frames are transmitted as raw JPEG `Blob`s (no base64 overhead) and rendered via `createImageBitmap` for smooth updates.

---

## Technology Stack

- **Frontend**: React 18, Vite, Tailwind CSS, Lucide Icons, HTML5 Canvas API, MediaDevices API (`getUserMedia`), WebSocket API
- **Backend**: Python, FastAPI, Uvicorn, OpenCV (`opencv-python-headless`), NumPy, ONNX Runtime
- **AI Model**: Pretrained [AnimeGANv3](https://github.com/TachibanaYoshino/AnimeGANv3) (`AnimeGANv3_Hayao_36.onnx`)

---

## Project Structure

```
c:\anime_real_world\
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── AnimePreview.jsx
│   │   │   ├── Camera.jsx
│   │   │   ├── Controls.jsx
│   │   │   ├── StatusIndicator.jsx
│   │   │   └── StyleSelector.jsx
│   │   ├── App.css
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── .env.example
│   ├── package.json
│   ├── tailwind.config.js
│   ├── vercel.json
│   └── vite.config.js
├── backend/
│   ├── models/
│   │   └── AnimeGANv3_Hayao_36.onnx
│   ├── .env.example
│   ├── anime_model.py
│   ├── camera_processor.py
│   ├── Dockerfile
│   ├── main.py
│   └── requirements.txt
├── AnimeGANv3/                  # Original cloned AnimeGANv3 repository
├── .gitignore
└── README.md
```

---

## Pretrained Model & Licensing

### Model Download
The pretrained Hayao checkpoint (`AnimeGANv3_Hayao_36.onnx`, ~4.0 MB) is sourced from the official AnimeGANv3 GitHub release:
- Direct download: `https://github.com/TachibanaYoshino/AnimeGANv3/releases/download/v1.1.0/AnimeGANv3_Hayao_36.onnx`
- Place the file in `backend/models/AnimeGANv3_Hayao_36.onnx`.
- Additional compatible checkpoints (such as `AnimeGANv3_Shinkai_46.onnx`) can be placed in `backend/models/` and will automatically appear as selectable styles.

### Model License
Per the [AnimeGANv3 README](https://github.com/TachibanaYoshino/AnimeGANv3#scroll-license):
> *"This repo is made freely available to academic and non-academic entities for non-commercial purposes such as academic research, teaching, scientific publications. Permission is granted to use the AnimeGANv3 given that you agree to my license terms. Regarding the request for commercial use, please contact us via email to help you obtain the authorization letter."*

**Important**: Do not deploy this model for commercial use without obtaining authorization from the AnimeGANv3 authors.

---

## Setup & Running Locally

### 1. Backend Setup
```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
```

Verify `backend/models/AnimeGANv3_Hayao_36.onnx` is present, then start the FastAPI server:
```powershell
uvicorn main:app --host 0.0.0.0 --port 8000
```

Verify the backend health check in your browser or terminal:
```
GET http://localhost:8000/health
```
It should return `"status": "ok"` and `"model_loaded": true`.

### 2. Frontend Setup
Open a second terminal:
```powershell
cd frontend
npm install
copy .env.example .env
npm run dev
```

Open `http://localhost:5173` in your browser.

---

## How to Use the Website

1. Confirm the **Model Ready** badge is green in the top bar.
2. Click **Start Camera** and grant browser camera permission.
3. On mobile devices, use the **Front Camera / Rear Camera** toggle to switch to the rear camera (`environment`) to point at your surroundings.
4. Click **Start Anime Transformation** to stream frames to the backend and view the real-time anime output side-by-side.
5. Adjust **Quality** (`Fast 256px`, `Balanced 384px`, `High Detail 512px`) to balance FPS and visual detail for your hardware, or click the fullscreen icon on the Anime Preview panel.

---

## Performance Notes

- **CPU Inference**: Achieves ~2.5–5 FPS depending on CPU speed and selected quality preset (`256px` ~4.4 FPS, `384px` ~2.7–3.3 FPS on tested CPU hardware).
- **GPU / Accelerator Inference**: Set `ANIME_DEVICE=auto` (default) in `backend/.env` and install `onnxruntime-gpu` (CUDA), `onnxruntime-openvino`, or `onnxruntime-directml` for significantly higher FPS (15–30+ FPS).

---

## Deployment

### HTTPS & Secure WebSockets (`wss://`)
Browsers **require HTTPS** to access `navigator.mediaDevices.getUserMedia` on any non-localhost domain (especially mobile browsers). When serving the frontend over HTTPS, the backend **must** also be served over HTTPS/WSS (`wss://your-backend-domain/ws/transform`), otherwise browsers will block mixed-content WebSocket connections.

### Frontend (Vercel)
1. Push the repository to GitHub (`.gitignore` excludes `backend/models/*.onnx` and `AnimeGANv3/`).
2. Import the `frontend/` directory as a Vite project on Vercel (`frontend/vercel.json` is included).
3. Set environment variables in Vercel:
   - `VITE_API_URL=https://your-backend-domain.com`
   - `VITE_WS_URL=wss://your-backend-domain.com/ws/transform`

### Backend (Docker / Python GPU Server)
1. Deploy `backend/` to a Python or GPU-enabled host (e.g., Railway, Render, Fly.io, AWS EC2/ECS, or GCP Cloud Run) using `backend/Dockerfile`.
2. Ensure `AnimeGANv3_Hayao_36.onnx` is mounted or downloaded into `/app/models/` during image build or startup.
3. Set `ALLOWED_ORIGINS=https://your-frontend-domain.vercel.app` in the backend environment.

---

## Troubleshooting

- **"Camera access requires HTTPS"**: On mobile devices over LAN IP (`http://192.168.x.x:5173`), browsers block `getUserMedia`. Use `localhost` on desktop or expose via HTTPS (e.g. Cloudflare Tunnel / ngrok / reverse proxy).
- **"Backend Unavailable"**: Ensure Uvicorn is running on port `8000` and `ALLOWED_ORIGINS` in `backend/.env` includes your frontend origin.
- **"Missing required pretrained weights"**: Download `AnimeGANv3_Hayao_36.onnx` into `backend/models/`.
- **Low FPS**: Switch the Quality selector in the UI to `Fast (256px)` or install `onnxruntime-gpu` / `onnxruntime-directml` on a machine with a supported GPU.
