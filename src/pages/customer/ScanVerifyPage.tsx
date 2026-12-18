import React, { useEffect, useState, useRef, useCallback } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { Html5Qrcode } from 'html5-qrcode';
import jsQR from 'jsqr';
import {
  Camera,
  CameraOff,
  RefreshCw,
  Upload,
  ScanLine,
  AlertCircle,
  Loader2,
  KeyRound,
  Fingerprint,
  CheckCircle2,
  ShieldCheck,
} from 'lucide-react';
import { apiRequest } from '../../services/api';
import { useToast } from '../../contexts/ToastContext';
import { VerificationReportCard } from '../../components/VerificationReportCard';
import { PufCameraCapture } from '../../components/PufCameraCapture';
import { SkeletonBlock, EmptyState, StatusLabel } from '../../components/NeumorphicUI';
import type {
  OrderRecord,
  OrderItem,
  VerificationApiResponse,
  PufChallengeSessionDto,
  PufPoseId,
  PufQualityCheckResult,
  PufVerificationReportDto,
} from '../../types';

interface CameraDeviceOption {
  id: string;
  label: string;
}

const SCANNER_ELEMENT_ID = 'trustmart-qr-reader';

export const ScanVerifyPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialItemId = searchParams.get('item') || '';
  const initialOrderId = searchParams.get('order') || '';
  const { showToast } = useToast();

  const [eligibleItems, setEligibleItems] = useState<Array<{ order: OrderRecord; item: OrderItem }>>([]);
  const [selectedItemId, setSelectedItemId] = useState(initialItemId);
  const [loadingOrders, setLoadingOrders] = useState(true);

  const [cameras, setCameras] = useState<CameraDeviceOption[]>([]);
  const [selectedCameraId, setSelectedCameraId] = useState<string>('');
  const [scanning, setScanning] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [manualPayload, setManualPayload] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [report, setReport] = useState<VerificationApiResponse | null>(null);

  // Layer 2 Optical PUF Challenge State
  const [pufChallenge, setPufChallenge] = useState<PufChallengeSessionDto | null>(null);
  const [startingPuf, setStartingPuf] = useState(false);
  const [submittingPuf, setSubmittingPuf] = useState(false);
  const [activeChallengeIdx, setActiveChallengeIdx] = useState(0);
  const [challengeCaptures, setChallengeCaptures] = useState<
    Record<string, { dataUrl: string; quality: PufQualityCheckResult }>
  >({});
  const [pufReport, setPufReport] = useState<PufVerificationReportDto | null>(null);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const submittingLockRef = useRef(false);

  const stopScanner = useCallback(async () => {
    const instance = scannerRef.current;
    if (!instance) {
      setScanning(false);
      return;
    }
    try {
      if (instance.isScanning) {
        await instance.stop();
      }
      await instance.clear();
    } catch {
      // Ignore cleanup errors when stream already ended
    } finally {
      scannerRef.current = null;
      setScanning(false);
    }
  }, []);

  const loadEligibleOrders = useCallback(async () => {
    try {
      const data = await apiRequest<{ orders: OrderRecord[] }>('/api/customer/orders');
      const list: Array<{ order: OrderRecord; item: OrderItem }> = [];
      for (const ord of data.orders) {
        if (ord.status === 'DELIVERED' || ord.status === 'VERIFIED') {
          for (const item of ord.items) {
            list.push({ order: ord, item });
          }
        }
      }
      setEligibleItems(list);
      setSelectedItemId((current) => {
        if (current && list.some((entry) => entry.item.id === current)) {
          return current;
        }
        if (initialItemId && list.some((entry) => entry.item.id === initialItemId)) {
          return initialItemId;
        }
        if (initialOrderId) {
          const orderEntries = list.filter((entry) => entry.order.id === initialOrderId);
          if (orderEntries.length > 0) {
            const pendingInOrder = orderEntries.find((e) => e.item.verificationStatus !== 'VERIFIED');
            return (pendingInOrder || orderEntries[0]).item.id;
          }
        }
        if (list.length > 0) {
          const pending = list.find((e) => e.item.verificationStatus !== 'VERIFIED');
          return (pending || list[0]).item.id;
        }
        return '';
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load orders', 'error');
    } finally {
      setLoadingOrders(false);
    }
  }, [initialItemId, initialOrderId, showToast]);

  useEffect(() => {
    void loadEligibleOrders();
    return () => {
      void stopScanner();
    };
  }, [loadEligibleOrders, stopScanner]);

  const startPufChallenge = useCallback(
    async (orderItemIdOverride?: string) => {
      const targetItemId = orderItemIdOverride || selectedItemId;
      if (!targetItemId) return;
      setStartingPuf(true);
      setPufReport(null);
      setChallengeCaptures({});
      setActiveChallengeIdx(0);
      try {
        const res = await apiRequest<{ challenge: PufChallengeSessionDto }>(
          '/api/customer/puf/challenge/start',
          {
            method: 'POST',
            body: JSON.stringify({ orderItemId: targetItemId }),
          }
        );
        setPufChallenge(res.challenge);
      } catch (err) {
        showToast(
          err instanceof Error ? err.message : 'Unable to start Optical PUF challenge',
          'error'
        );
      } finally {
        setStartingPuf(false);
      }
    },
    [selectedItemId, showToast]
  );

  const submitQrPayload = useCallback(
    async (qrPayload: string) => {
      if (!selectedItemId || submittingLockRef.current) return;
      submittingLockRef.current = true;
      setVerifying(true);
      await stopScanner();
      try {
        const res = await apiRequest<VerificationApiResponse>('/api/customer/verify', {
          method: 'POST',
          body: JSON.stringify({
            orderItemId: selectedItemId,
            qrPayload: qrPayload.trim(),
          }),
        });
        setReport(res);
        setPufReport(res.pufReport || null);
        setPufChallenge(null);
        setManualPayload('');
        await loadEligibleOrders();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Verification request failed', 'error');
      } finally {
        setVerifying(false);
        submittingLockRef.current = false;
      }
    },
    [selectedItemId, stopScanner, showToast, loadEligibleOrders]
  );

  const submitPufChallenge = async () => {
    if (!pufChallenge) return;
    const poses = pufChallenge.requestedPoses;
    if (poses.some((p) => !challengeCaptures[p.poseId])) {
      showToast('Capture all 3 randomized optical seal angles before submitting.', 'error');
      return;
    }

    setSubmittingPuf(true);
    try {
      const res = await apiRequest<{ report: PufVerificationReportDto }>(
        '/api/customer/puf/challenge/submit',
        {
          method: 'POST',
          body: JSON.stringify({
            sessionToken: pufChallenge.sessionToken,
            challengeNonce: pufChallenge.challengeNonce,
            captures: poses.map((p) => ({
              poseId: p.poseId,
              imageDataUrl: challengeCaptures[p.poseId].dataUrl,
            })),
          }),
        }
      );
      setPufReport(res.report);
      setPufChallenge(null);
      await loadEligibleOrders();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Optical PUF verification failed',
        'error'
      );
    } finally {
      setSubmittingPuf(false);
    }
  };

  const startScanner = async (overrideCameraId?: string) => {
    setCameraError('');
    setReport(null);
    await stopScanner();

    try {
      const devices = await Html5Qrcode.getCameras();
      if (!devices || devices.length === 0) {
        setCameraError(
          'No camera detected on this device. Use "Upload QR Image" or manual payload entry below.'
        );
        return;
      }

      const mapped = devices.map((d) => ({
        id: d.id,
        label: d.label || 'Camera',
      }));
      setCameras(mapped);

      const rearCamera = mapped.find((c) => /back|rear|environment/i.test(c.label));
      const targetId = overrideCameraId || selectedCameraId || rearCamera?.id || mapped[0].id;
      setSelectedCameraId(targetId);

      const html5Qr = new Html5Qrcode(SCANNER_ELEMENT_ID, { verbose: false });
      scannerRef.current = html5Qr;

      await html5Qr.start(
        overrideCameraId || selectedCameraId
          ? { deviceId: { exact: targetId } }
          : { facingMode: 'environment' },
        {
          fps: 10,
          qrbox: { width: 240, height: 240 },
          aspectRatio: 1,
        },
        (decodedText) => {
          void submitQrPayload(decodedText);
        },
        () => {
          // Ignore per-frame decode misses while scanning
        }
      );

      setScanning(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/permission|notallowed/i.test(msg)) {
        setCameraError(
          'Camera permission was denied. Grant camera access in browser settings or upload a QR image below.'
        );
      } else if (/secure|https/i.test(msg)) {
        setCameraError(
          'Smartphone camera access requires an HTTPS origin. Open TrustMart via HTTPS or upload the QR image below.'
        );
      } else {
        setCameraError(
          'Unable to initialize camera preview. You can upload the product QR PNG/JPG image directly below.'
        );
      }
      await stopScanner();
    }
  };

  const handleSwitchCamera = async () => {
    if (cameras.length < 2) return;
    const currentIdx = cameras.findIndex((c) => c.id === selectedCameraId);
    const nextCam = cameras[(currentIdx + 1) % cameras.length];
    setSelectedCameraId(nextCam.id);
    if (scanning) {
      await startScanner(nextCam.id);
    }
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;

    setCameraError('');
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Could not initialize image decoder');
      }
      ctx.drawImage(bitmap, 0, 0);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imageData.data, imageData.width, imageData.height);
      if (!decoded || !decoded.data) {
        showToast('No readable QR code found in the uploaded image.', 'error');
        return;
      }
      await submitQrPayload(decoded.data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to decode QR image', 'error');
    } finally {
      input.value = '';
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualPayload.trim()) {
      showToast('Enter a QR payload (e.g. TM1:...) to verify.', 'error');
      return;
    }
    await submitQrPayload(manualPayload);
  };

  const selectedEntry = eligibleItems.find((e) => e.item.id === selectedItemId);

  if (loadingOrders) {
    return <SkeletonBlock className="h-96" />;
  }

  if (eligibleItems.length === 0) {
    return (
      <EmptyState
        icon={<ScanLine className="w-6 h-6" />}
        title="No delivered orders ready to verify"
        description="Confirm delivery on a shipped order in My Orders before scanning its QR label."
        action={
          <Link
            to="/customer/orders"
            className="neu-btn-primary rounded-xl px-5 py-2.5 text-sm font-semibold"
          >
            Go to My Orders
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="no-print">
        <h1 className="font-display text-2xl md:text-3xl font-bold text-[#1A202C]">
          Scan & Verify Product
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Layer 1 verifies the SHA-256 cryptographic QR label; Optical PUF-sealed units proceed to a
          randomized 3-angle physical surface challenge.
        </p>
      </div>

      {/* Interactive Layer 2: 3-Pose Optical PUF Challenge View */}
      {pufChallenge ? (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 neu-card rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-[#059669]">
                <Fingerprint className="w-5 h-5" />
              </div>
              <div>
                <h2 className="font-display text-base font-bold text-[#1A202C]">
                  Layer 2: Optical PUF Challenge
                </h2>
                <p className="font-mono-tabular text-[11px] text-slate-500">
                  Seal {pufChallenge.sealCode} · {pufChallenge.requestedPoses.length} Random Poses
                </p>
              </div>
            </div>

            <div className="space-y-2">
              {pufChallenge.requestedPoses.map((pose, idx) => {
                const cap = challengeCaptures[pose.poseId];
                const isActive = idx === activeChallengeIdx;
                return (
                  <button
                    key={pose.poseId}
                    type="button"
                    onClick={() => setActiveChallengeIdx(idx)}
                    className={`w-full rounded-xl p-3 text-left text-xs transition-all cursor-pointer flex items-center justify-between ${
                      isActive
                        ? 'bg-[#059669] text-white shadow-xs'
                        : cap
                          ? 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                          : 'neu-inset text-slate-700'
                    }`}
                  >
                    <div>
                      <span className="font-bold block">
                        Challenge {idx + 1}/3: {pose.shortLabel}
                      </span>
                      <span className={`text-[11px] ${isActive ? 'text-emerald-100' : 'text-slate-500'}`}>
                        {cap
                          ? `Captured (Quality ${cap.quality.qualityScore}/100)`
                          : 'Awaiting live capture or image'}
                      </span>
                    </div>
                    {cap ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                    ) : (
                      <Camera className="w-4 h-4 shrink-0 opacity-75" />
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              disabled={
                submittingPuf ||
                pufChallenge.requestedPoses.some((p) => !challengeCaptures[p.poseId])
              }
              onClick={() => void submitPufChallenge()}
              className="w-full neu-btn-primary rounded-xl py-3 px-4 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {submittingPuf ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Computing CV Feature Similarity...</span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4" />
                  <span>Submit 3 Challenge Images</span>
                </>
              )}
            </button>
          </div>

          <div className="lg:col-span-7">
            {pufChallenge.requestedPoses[activeChallengeIdx] && (
              <PufCameraCapture
                key={pufChallenge.requestedPoses[activeChallengeIdx].poseId}
                pose={pufChallenge.requestedPoses[activeChallengeIdx]}
                sampleLabel={`Challenge Angle ${activeChallengeIdx + 1} of 3`}
                capturedDataUrl={
                  challengeCaptures[pufChallenge.requestedPoses[activeChallengeIdx].poseId]
                    ?.dataUrl || null
                }
                qualityResult={
                  challengeCaptures[pufChallenge.requestedPoses[activeChallengeIdx].poseId]
                    ?.quality || null
                }
                disabled={submittingPuf}
                onCaptured={({ dataUrl, quality }) => {
                  const poseId: PufPoseId =
                    pufChallenge.requestedPoses[activeChallengeIdx].poseId;
                  setChallengeCaptures((prev) => ({
                    ...prev,
                    [poseId]: { dataUrl, quality },
                  }));
                  if (quality.passed && activeChallengeIdx < 2) {
                    setActiveChallengeIdx(activeChallengeIdx + 1);
                  }
                }}
                onRecapture={() => {
                  const poseId = pufChallenge.requestedPoses[activeChallengeIdx].poseId;
                  setChallengeCaptures((prev) => {
                    const next = { ...prev };
                    delete next[poseId];
                    return next;
                  });
                }}
              />
            )}
          </div>
        </div>
      ) : report ? (
        <VerificationReportCard
          report={report}
          pufReport={pufReport}
          onRetryScan={() => {
            setReport(null);
            setPufReport(null);
            setPufChallenge(null);
          }}
          onStartPufChallenge={() => void startPufChallenge(report.orderItemId || selectedItemId)}
        />
      ) : (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Selected Order Item Card + Alternative Methods */}
          <div className="lg:col-span-5 neu-card rounded-2xl p-6 space-y-5">
            <div>
              <label htmlFor="select-order-item" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Order Item to Authenticate
              </label>
              <select
                id="select-order-item"
                value={selectedItemId}
                onChange={(e) => setSelectedItemId(e.target.value)}
                className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm"
              >
                {eligibleItems.map(({ order, item }) => (
                  <option key={item.id} value={item.id}>
                    {order.orderNumber} — {item.productName} ({item.serialNumber})
                    {item.hasPufSeal ? ' [Dual-Layer PUF]' : ''}
                    {item.verificationStatus === 'VERIFIED' ? ' ✓' : ''}
                  </option>
                ))}
              </select>
            </div>

            {selectedEntry && (
              <div className="neu-inset rounded-2xl p-4 space-y-2 text-xs">
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">Order Reference</span>
                  <span className="font-mono-tabular font-bold text-[#1A202C]">
                    {selectedEntry.order.orderNumber}
                  </span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-slate-500">Verification Status</span>
                  <StatusLabel status={selectedEntry.item.verificationStatus} />
                </div>
                {selectedEntry.item.hasPufSeal && (
                  <div className="flex justify-between items-center">
                    <span className="text-slate-500">Optical PUF Layer</span>
                    <span className="font-mono-tabular font-semibold text-[#059669]">
                      {selectedEntry.item.pufSealCode} ({selectedEntry.item.dualLayerStatus})
                    </span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span className="text-slate-500">Manufacturer</span>
                  <span className="font-semibold text-[#1A202C]">
                    {selectedEntry.item.companyName}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Allocated Unit / Serial</span>
                  <span className="font-mono-tabular font-semibold text-[#1A202C]">
                    {selectedEntry.item.unitCode} · {selectedEntry.item.serialNumber}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Bound SHA-256 Hash</span>
                  <span className="font-mono-tabular text-[#059669]">
                    {selectedEntry.item.maskedExpectedHash}
                  </span>
                </div>
              </div>
            )}

            {/* Resume Layer 2 directly if QR already verified for this item */}
            {selectedEntry?.item.hasPufSeal &&
              selectedEntry.item.dualLayerStatus !== 'PENDING' &&
              selectedEntry.item.verificationStatus !== 'VERIFIED' && (
                <button
                  type="button"
                  disabled={startingPuf}
                  onClick={() => void startPufChallenge(selectedEntry.item.id)}
                  className="w-full neu-btn-primary rounded-xl py-3 px-4 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Fingerprint className="w-4 h-4" />
                  <span>
                    {startingPuf
                      ? 'Generating 3-Angle Challenge...'
                      : 'Launch Layer 2 Optical PUF Challenge'}
                  </span>
                </button>
              )}

            <div className="pt-3 border-t border-slate-300/50 space-y-3">
              <div>
                <p className="text-xs font-semibold text-slate-700 mb-2">
                  Method 2: Upload QR Code Image (PNG / JPG)
                </p>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleImageUpload}
                  className="sr-only"
                  id="qr-upload-input"
                />
                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => fileInputRef.current?.click()}
                  className="w-full neu-btn rounded-xl py-3 px-4 text-xs font-semibold text-[#1A202C] inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-[#059669]" />
                  <span>Upload QR Label Image (PNG / JPG)</span>
                </button>
              </div>

              <form onSubmit={handleManualSubmit} className="pt-3 border-t border-slate-300/40 space-y-2">
                <label
                  htmlFor="manual-qr-payload"
                  className="block text-xs font-semibold text-slate-700"
                >
                  Method 3: Manual QR Payload Entry (Accessibility / Debug)
                </label>
                <div className="flex gap-2">
                  <input
                    id="manual-qr-payload"
                    type="text"
                    value={manualPayload}
                    onChange={(e) => setManualPayload(e.target.value)}
                    placeholder="TM1:<64-character-token>"
                    className="flex-1 min-w-0 neu-input rounded-xl px-3 py-2 text-xs font-mono-tabular"
                  />
                  <button
                    type="submit"
                    disabled={verifying || !manualPayload.trim()}
                    className="neu-btn rounded-xl px-3.5 py-2 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    <KeyRound className="w-3.5 h-3.5 text-[#059669]" />
                    <span>Verify</span>
                  </button>
                </div>
              </form>
            </div>
          </div>

          {/* Camera Viewport */}
          <div className="lg:col-span-7 neu-card rounded-3xl p-5 md:p-6">
            <div className="relative rounded-2xl overflow-hidden bg-slate-900 min-h-[290px] flex items-center justify-center">
              <div id={SCANNER_ELEMENT_ID} className="w-full" />

              {!scanning && !verifying && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center text-slate-200 bg-slate-900/95">
                  <div className="w-14 h-14 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-[#10B981] mb-3">
                    <Camera className="w-7 h-7" />
                  </div>
                  <p className="font-display font-semibold text-base text-white">
                    Rear Camera QR Scanner Ready
                  </p>
                  <p className="text-xs text-slate-400 mt-1 max-w-xs">
                    Press Start Scanner to activate your camera and align the product QR code inside
                    the frame.
                  </p>
                </div>
              )}

              {verifying && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900/85 text-white p-6">
                  <Loader2 className="w-8 h-8 text-[#10B981] animate-spin mb-3" />
                  <p className="font-display font-semibold text-sm">
                    Verifying SHA-256 Cryptographic Identity...
                  </p>
                </div>
              )}
            </div>

            {cameraError && (
              <div
                role="alert"
                className="mt-4 rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs text-[#DC2626] flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{cameraError}</span>
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center gap-3">
              {!scanning ? (
                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => startScanner()}
                  className="flex-1 min-w-[160px] neu-btn-primary rounded-xl py-3 px-4 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Camera className="w-4 h-4" />
                  <span>Start Scanner</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void stopScanner()}
                  className="flex-1 min-w-[160px] neu-btn rounded-xl py-3 px-4 text-sm font-semibold text-[#DC2626] inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <CameraOff className="w-4 h-4" />
                  <span>Stop Scanner</span>
                </button>
              )}

              {cameras.length > 1 && (
                <button
                  type="button"
                  onClick={handleSwitchCamera}
                  className="neu-btn rounded-xl py-3 px-4 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-2 cursor-pointer"
                >
                  <RefreshCw className="w-4 h-4 text-[#059669]" />
                  <span>Switch Camera</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
