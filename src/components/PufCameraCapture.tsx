import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Camera,
  CameraOff,
  RotateCcw,
  Upload,
  CheckCircle2,
  AlertTriangle,
  Compass,
  Sparkles,
} from 'lucide-react';
import type { PufPoseDefinition, PufPoseId, PufQualityCheckResult } from '../types';

interface LiveMetrics {
  sharpnessScore: number;
  glareRatio: number;
  meanBrightness: number;
  contrastStd: number;
}

export function analyzeCanvasQualityClient(
  canvas: HTMLCanvasElement,
  poseId: PufPoseId
): PufQualityCheckResult {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return {
      passed: false,
      qualityScore: 0,
      sharpnessScore: 0,
      glareRatio: 0,
      meanBrightness: 0,
      contrastStd: 0,
      estimatedPitchDeg: 0,
      estimatedYawDeg: 0,
      orientationLabel: 'Unavailable',
      poseConsistencyScore: 0,
      reasons: ['Canvas context unavailable'],
    };
  }

  const w = canvas.width;
  const h = canvas.height;
  const imgData = ctx.getImageData(0, 0, w, h).data;
  const size = 128;
  const luma = new Float32Array(size * size);

  let sum = 0;
  let glareCount = 0;
  for (let y = 0; y < size; y++) {
    const sy = Math.min(h - 1, Math.floor((y / size) * h));
    for (let x = 0; x < size; x++) {
      const sx = Math.min(w - 1, Math.floor((x / size) * w));
      const idx = (sy * w + sx) * 4;
      const yVal = 0.299 * imgData[idx] + 0.587 * imgData[idx + 1] + 0.114 * imgData[idx + 2];
      luma[y * size + x] = yVal;
      sum += yVal;
      if (yVal >= 248) glareCount++;
    }
  }

  const n = size * size;
  const meanBrightness = sum / n;
  const glareRatio = (glareCount / n) * 100;

  let varSum = 0;
  for (let i = 0; i < n; i++) {
    const d = luma[i] - meanBrightness;
    varSum += d * d;
  }
  const contrastStd = Math.sqrt(varSum / n);

  let lapSum = 0;
  let lapSq = 0;
  let lapCount = 0;
  let leftE = 0;
  let rightE = 0;
  let topE = 0;
  let botE = 0;

  for (let y = 1; y < size - 1; y++) {
    for (let x = 1; x < size - 1; x++) {
      const idx = y * size + x;
      const lap =
        -4 * luma[idx] + luma[idx - 1] + luma[idx + 1] + luma[idx - size] + luma[idx + size];
      lapSum += lap;
      lapSq += lap * lap;
      lapCount++;

      const e =
        Math.abs(luma[idx + 1] - luma[idx - 1]) + Math.abs(luma[idx + size] - luma[idx - size]);
      if (x < size / 2) leftE += e;
      else rightE += e;
      if (y < size / 2) topE += e;
      else botE += e;
    }
  }

  const lapMean = lapSum / lapCount;
  const lapVar = Math.max(0, lapSq / lapCount - lapMean * lapMean);
  const sharpnessScore = Math.max(0, Math.min(100, Math.round(Math.sqrt(lapVar) * 2.2)));

  const estimatedYawDeg = Math.round(((rightE - leftE) / (leftE + rightE + 1e-6)) * 90);
  const estimatedPitchDeg = Math.round(((botE - topE) / (topE + botE + 1e-6)) * 90);

  const reasons: string[] = [];
  if (sharpnessScore < 60) {
    reasons.push(`Focus too blurry (sharpness ${sharpnessScore} < 60).`);
  }
  if (glareRatio > 18) {
    reasons.push(`Too much specular glare (${glareRatio.toFixed(1)}% > 18%).`);
  }
  if (meanBrightness < 32) {
    reasons.push(`Underexposed (${Math.round(meanBrightness)}/255 < 32).`);
  } else if (meanBrightness > 232) {
    reasons.push(`Overexposed (${Math.round(meanBrightness)}/255 > 232).`);
  }
  if (contrastStd < 10) {
    reasons.push(`Insufficient micro-texture contrast (${contrastStd.toFixed(1)} < 10).`);
  }

  const qualityScore = Math.max(
    0,
    Math.min(
      100,
      Math.round(
        0.45 * sharpnessScore +
          0.25 * Math.max(0, 100 - glareRatio * 3.2) +
          0.15 * Math.max(10, 100 - Math.abs(meanBrightness - 130) * 0.85) +
          0.15 * Math.min(100, contrastStd * 2.1)
      )
    )
  );

  let orientationLabel = '0° Center';
  if (poseId === 'POSE_B_LEFT_30') orientationLabel = 'Target -30° Left';
  else if (poseId === 'POSE_C_RIGHT_30') orientationLabel = 'Target +30° Right';
  else if (poseId === 'POSE_D_FWD_30') orientationLabel = 'Target +30° Forward';
  else if (poseId === 'POSE_E_BACK_30') orientationLabel = 'Target -30° Back';

  return {
    passed: reasons.length === 0,
    qualityScore,
    sharpnessScore,
    glareRatio: Number(glareRatio.toFixed(2)),
    meanBrightness: Number(meanBrightness.toFixed(1)),
    contrastStd: Number(contrastStd.toFixed(2)),
    estimatedPitchDeg,
    estimatedYawDeg,
    orientationLabel,
    poseConsistencyScore: 85,
    reasons,
  };
}

interface PufCameraCaptureProps {
  pose: PufPoseDefinition;
  sampleLabel?: string;
  capturedDataUrl?: string | null;
  qualityResult?: PufQualityCheckResult | null;
  captureMode?: string;
  onCaptured: (params: {
    dataUrl: string;
    quality: PufQualityCheckResult;
    source: 'LIVE_CAMERA' | 'UPLOAD_FALLBACK';
  }) => Promise<void> | void;
  onRecapture: () => void;
  verifyServerQuality?: (
    poseId: PufPoseId,
    dataUrl: string
  ) => Promise<PufQualityCheckResult>;
  disabled?: boolean;
}

export const PufCameraCapture: React.FC<PufCameraCaptureProps> = ({
  pose,
  sampleLabel,
  capturedDataUrl,
  qualityResult,
  onCaptured,
  onRecapture,
  verifyServerQuality,
  disabled = false,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [processing, setProcessing] = useState(false);
  const [liveMetrics, setLiveMetrics] = useState<LiveMetrics | null>(null);
  const [deviceTilt, setDeviceTilt] = useState<{ beta: number; gamma: number } | null>(null);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setLiveMetrics(null);
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, [stopCamera]);

  // Listen to real DeviceOrientationEvent when supported on mobile browsers
  useEffect(() => {
    if (!cameraActive) return;
    const handler = (ev: DeviceOrientationEvent) => {
      if (typeof ev.beta === 'number' && typeof ev.gamma === 'number') {
        setDeviceTilt({
          beta: Math.round(ev.beta),
          gamma: Math.round(ev.gamma),
        });
      }
    };
    window.addEventListener('deviceorientation', handler);
    return () => window.removeEventListener('deviceorientation', handler);
  }, [cameraActive]);

  // Live optical quality sampling loop while camera preview is active
  useEffect(() => {
    if (!cameraActive) return;
    const timer = window.setInterval(() => {
      const video = videoRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) return;

      const sampleCanvas = document.createElement('canvas');
      sampleCanvas.width = 160;
      sampleCanvas.height = 160;
      const ctx = sampleCanvas.getContext('2d');
      if (!ctx) return;

      const side = Math.min(video.videoWidth, video.videoHeight);
      const sx = (video.videoWidth - side) / 2;
      const sy = (video.videoHeight - side) / 2;
      ctx.drawImage(video, sx, sy, side, side, 0, 0, 160, 160);
      const q = analyzeCanvasQualityClient(sampleCanvas, pose.poseId);
      setLiveMetrics({
        sharpnessScore: q.sharpnessScore,
        glareRatio: q.glareRatio,
        meanBrightness: q.meanBrightness,
        contrastStd: q.contrastStd,
      });
    }, 350);

    return () => window.clearInterval(timer);
  }, [cameraActive, pose.poseId]);

  const startCamera = async () => {
    setCameraError('');
    stopCamera();
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Live camera API is unavailable in this browser. Use "Upload Seal Image" below.'
      );
      return;
    }

    try {
      const orientationApi = window.DeviceOrientationEvent as
        | (typeof DeviceOrientationEvent & { requestPermission?: () => Promise<'granted' | 'denied'> })
        | undefined;
      if (orientationApi && typeof orientationApi.requestPermission === 'function') {
        await orientationApi.requestPermission().catch(() => 'denied');
      }
    } catch {
      // Orientation permission unsupported or dismissed; camera capture continues normally
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 960 },
          height: { ideal: 960 },
        },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setCameraActive(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/permission|notallowed/i.test(msg)) {
        setCameraError(
          'Camera permission denied. Allow access in browser settings or upload a captured optical seal image.'
        );
      } else {
        setCameraError(
          'Unable to start live camera preview on this device. Use "Upload Seal Image" below.'
        );
      }
      stopCamera();
    }
  };

  const finalizeCanvasCapture = async (
    canvas: HTMLCanvasElement,
    source: 'LIVE_CAMERA' | 'UPLOAD_FALLBACK'
  ) => {
    setProcessing(true);
    try {
      const dataUrl = canvas.toDataURL('image/png');
      const localQuality = analyzeCanvasQualityClient(canvas, pose.poseId);
      let finalQuality = localQuality;
      if (verifyServerQuality) {
        try {
          finalQuality = await verifyServerQuality(pose.poseId, dataUrl);
        } catch {
          finalQuality = localQuality;
        }
      }
      await onCaptured({ dataUrl, quality: finalQuality, source });
      stopCamera();
    } finally {
      setProcessing(false);
    }
  };

  const handleCaptureFrame = async () => {
    const video = videoRef.current;
    if (!video || video.readyState < 2) return;
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const side = Math.min(video.videoWidth, video.videoHeight);
    const sx = (video.videoWidth - side) / 2;
    const sy = (video.videoHeight - side) / 2;
    ctx.drawImage(video, sx, sy, side, side, 0, 0, 256, 256);

    await finalizeCanvasCapture(canvas, 'LIVE_CAMERA');
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    setCameraError('');
    setProcessing(true);
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 256;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      const side = Math.min(bitmap.width, bitmap.height);
      const sx = (bitmap.width - side) / 2;
      const sy = (bitmap.height - side) / 2;
      ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, 256, 256);

      await finalizeCanvasCapture(canvas, 'UPLOAD_FALLBACK');
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Failed to decode uploaded seal image');
      setProcessing(false);
    } finally {
      input.value = '';
    }
  };

  return (
    <div className="neu-card rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-[#059669]" />
            <h3 className="font-display text-base font-bold text-[#1A202C]">
              {pose.label}
            </h3>
            {sampleLabel && (
              <span className="px-2 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-[11px] font-semibold text-[#059669]">
                {sampleLabel}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-600 mt-1">{pose.guidanceText}</p>
        </div>

        <div className="text-right text-[11px] font-mono-tabular text-slate-600 neu-inset rounded-lg px-2.5 py-1">
          Target Pitch {pose.targetPitch >= 0 ? `+${pose.targetPitch}°` : `${pose.targetPitch}°`} ·
          Yaw {pose.targetYaw >= 0 ? `+${pose.targetYaw}°` : `${pose.targetYaw}°`}
        </div>
      </div>

      {/* Viewport: Captured Preview or Live Camera Feed */}
      <div className="relative rounded-2xl overflow-hidden bg-slate-900 aspect-square max-h-[300px] mx-auto w-full flex items-center justify-center">
        {capturedDataUrl ? (
          <>
            <img
              src={capturedDataUrl}
              alt={`${pose.shortLabel} optical seal capture`}
              className="w-full h-full object-contain bg-slate-950"
            />
            <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-slate-900/80 text-white text-[11px] font-semibold flex items-center gap-1.5">
              {qualityResult?.passed ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#10B981]" />
                  <span>Quality Passed ({qualityResult.qualityScore}/100)</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                  <span>Recapture Recommended</span>
                </>
              )}
            </div>
          </>
        ) : (
          <>
            <video
              ref={videoRef}
              playsInline
              muted
              className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
            />

            {!cameraActive && (
              <div className="p-6 text-center text-slate-200 flex flex-col items-center justify-center">
                <div className="w-12 h-12 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-[#10B981] mb-3">
                  <Sparkles className="w-6 h-6" />
                </div>
                <p className="font-display font-semibold text-sm text-white">
                  Optical Seal Capture ({pose.shortLabel})
                </p>
                <p className="text-xs text-slate-400 mt-1 max-w-xs">
                  Start your camera with live focus & angle guidance, or upload a crisp image of the
                  optical PUF seal at {pose.shortLabel}.
                </p>
              </div>
            )}

            {/* Guided Angle Reticle Overlay */}
            {cameraActive && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div
                  className="w-44 h-44 rounded-2xl border-2 border-dashed border-[#10B981] shadow-[0_0_0_9999px_rgba(15,23,42,0.35)] flex items-center justify-center transition-transform"
                  style={{
                    transform: `perspective(400px) rotateX(${pose.targetPitch * 0.45}deg) rotateY(${
                      pose.targetYaw * 0.45
                    }deg)`,
                  }}
                >
                  <span className="px-2 py-0.5 rounded bg-slate-950/75 text-[10px] font-mono-tabular text-emerald-300">
                    {pose.shortLabel}
                  </span>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Live Camera Frame Quality Meters */}
      {cameraActive && liveMetrics && (
        <div className="grid grid-cols-3 gap-2 text-[11px] neu-inset rounded-xl p-2.5">
          <div>
            <span className="text-slate-500 block">Sharpness</span>
            <span
              className={`font-mono-tabular font-bold ${
                liveMetrics.sharpnessScore >= 60 ? 'text-[#059669]' : 'text-amber-600'
              }`}
            >
              {liveMetrics.sharpnessScore}/100
            </span>
          </div>
          <div>
            <span className="text-slate-500 block">Glare</span>
            <span
              className={`font-mono-tabular font-bold ${
                liveMetrics.glareRatio <= 18 ? 'text-[#059669]' : 'text-[#DC2626]'
              }`}
            >
              {liveMetrics.glareRatio.toFixed(1)}%
            </span>
          </div>
          <div>
            <span className="text-slate-500 block">
              {deviceTilt ? 'Tilt (P/Y)' : 'Brightness'}
            </span>
            <span className="font-mono-tabular font-bold text-[#1A202C]">
              {deviceTilt
                ? `${deviceTilt.beta}°/${deviceTilt.gamma}°`
                : `${Math.round(liveMetrics.meanBrightness)}/255`}
            </span>
          </div>
        </div>
      )}

      {/* Quality Check Result Summary */}
      {qualityResult && (
        <div
          className={`rounded-xl p-3 text-xs space-y-1.5 border ${
            qualityResult.passed
              ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
            <span>
              Quality Score: {qualityResult.qualityScore}/100 · Sharpness{' '}
              {qualityResult.sharpnessScore} · Glare {qualityResult.glareRatio}%
            </span>
            <span className="font-mono-tabular">{qualityResult.orientationLabel}</span>
          </div>
          {!qualityResult.passed && qualityResult.reasons.length > 0 && (
            <p className="text-[11px]">{qualityResult.reasons.join(' ')}</p>
          )}
        </div>
      )}

      {cameraError && (
        <p role="alert" className="text-xs text-[#DC2626] bg-red-50 border border-red-200 rounded-xl px-3 py-2">
          {cameraError}
        </p>
      )}

      {/* Action Controls */}
      <div className="flex flex-wrap items-center gap-2.5">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={handleFileUpload}
          className="sr-only"
          aria-label={`Upload image for ${pose.shortLabel}`}
        />

        {capturedDataUrl ? (
          <>
            <button
              type="button"
              disabled={disabled || processing}
              onClick={() => {
                onRecapture();
              }}
              className="flex-1 neu-btn rounded-xl py-2.5 px-3 text-xs font-semibold text-[#1A202C] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#059669]" />
              <span>Recapture Shot</span>
            </button>
            <button
              type="button"
              disabled={disabled || processing}
              onClick={() => fileInputRef.current?.click()}
              className="neu-btn rounded-xl py-2.5 px-3 text-xs font-semibold text-[#1A202C] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[#059669]" />
              <span>Replace File</span>
            </button>
          </>
        ) : (
          <>
            {!cameraActive ? (
              <button
                type="button"
                disabled={disabled || processing}
                onClick={() => void startCamera()}
                className="flex-1 min-w-[140px] neu-btn-primary rounded-xl py-2.5 px-3 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                <span>Start Camera</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={disabled || processing}
                  onClick={() => void handleCaptureFrame()}
                  className="flex-1 min-w-[140px] neu-btn-primary rounded-xl py-2.5 px-3 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{processing ? 'Analyzing...' : 'Capture Angle'}</span>
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="neu-btn rounded-xl py-2.5 px-3 text-xs font-semibold text-[#DC2626] inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <CameraOff className="w-3.5 h-3.5" />
                  <span>Stop</span>
                </button>
              </>
            )}

            <button
              type="button"
              disabled={disabled || processing}
              onClick={() => fileInputRef.current?.click()}
              className="neu-btn rounded-xl py-2.5 px-3 text-xs font-semibold text-[#1A202C] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-[#059669]" />
              <span>{processing ? 'Processing...' : 'Upload Seal Image'}</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
};
