import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  ShieldCheck,
  CheckCircle2,
  SlidersHorizontal,
  Ban,
  Camera,
  RotateCcw,
  Fingerprint,
  Loader2,
} from 'lucide-react';
import { apiRequest, formatDateTime } from '../../services/api';
import { useToast } from '../../contexts/ToastContext';
import { PufCameraCapture } from '../../components/PufCameraCapture';
import { SkeletonBlock, StatusLabel, EmptyState } from '../../components/NeumorphicUI';
import type {
  ProductUnitSummary,
  PufCalibrationSettingsDto,
  PufPoseDefinition,
  PufPoseId,
  PufQualityCheckResult,
  PufSealSummary,
} from '../../types';

interface EnrollmentSlot {
  poseId: PufPoseId;
  sampleIndex: 1 | 2;
  dataUrl: string | null;
  quality: PufQualityCheckResult | null;
  source: 'LIVE_CAMERA' | 'UPLOAD_FALLBACK';
}

export const PufEnrollmentPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialUnitId = searchParams.get('unit') || '';
  const { showToast } = useToast();

  const [units, setUnits] = useState<ProductUnitSummary[]>([]);
  const [poses, setPoses] = useState<PufPoseDefinition[]>([]);
  const [calibration, setCalibration] = useState<PufCalibrationSettingsDto | null>(null);
  const [selectedUnitId, setSelectedUnitId] = useState(initialUnitId);
  const [existingSeal, setExistingSeal] = useState<PufSealSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingUnitDetail, setLoadingUnitDetail] = useState(false);

  const [sealDescription, setSealDescription] = useState('');
  const [slots, setSlots] = useState<EnrollmentSlot[]>([]);
  const [activeSlotIdx, setActiveSlotIdx] = useState(0);
  const [enrolling, setEnrolling] = useState(false);

  const [showCalibration, setShowCalibration] = useState(false);
  const [savingCalib, setSavingCalib] = useState(false);

  const buildEmptySlots = useCallback((poseList: PufPoseDefinition[]): EnrollmentSlot[] => {
    const out: EnrollmentSlot[] = [];
    for (const pose of poseList) {
      out.push({
        poseId: pose.poseId,
        sampleIndex: 1,
        dataUrl: null,
        quality: null,
        source: 'LIVE_CAMERA',
      });
      out.push({
        poseId: pose.poseId,
        sampleIndex: 2,
        dataUrl: null,
        quality: null,
        source: 'LIVE_CAMERA',
      });
    }
    return out;
  }, []);

  const loadInitial = useCallback(async () => {
    try {
      const [unitsRes, posesRes, calibRes] = await Promise.all([
        apiRequest<{ units: ProductUnitSummary[] }>('/api/company/units'),
        apiRequest<{ poses: PufPoseDefinition[] }>('/api/company/puf/poses'),
        apiRequest<{ calibration: PufCalibrationSettingsDto }>('/api/company/puf/calibration'),
      ]);

      setUnits(unitsRes.units);
      setPoses(posesRes.poses);
      setCalibration(calibRes.calibration);
      setSlots(buildEmptySlots(posesRes.poses));

      setSelectedUnitId((curr) => {
        if (curr && unitsRes.units.some((u) => u.id === curr)) return curr;
        if (initialUnitId && unitsRes.units.some((u) => u.id === initialUnitId)) {
          return initialUnitId;
        }
        const avail = unitsRes.units.find((u) => u.status === 'AVAILABLE');
        return (avail || unitsRes.units[0])?.id || '';
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to load PUF enrollment data', 'error');
    } finally {
      setLoading(false);
    }
  }, [buildEmptySlots, initialUnitId, showToast]);

  const loadUnitPufDetail = useCallback(
    async (unitId: string) => {
      if (!unitId) return;
      setLoadingUnitDetail(true);
      try {
        const res = await apiRequest<{ seal: PufSealSummary | null }>(
          `/api/company/puf/units/${unitId}`
        );
        setExistingSeal(res.seal);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to inspect unit seal', 'error');
      } finally {
        setLoadingUnitDetail(false);
      }
    },
    [showToast]
  );

  useEffect(() => {
    void loadInitial();
  }, [loadInitial]);

  useEffect(() => {
    if (selectedUnitId) {
      void loadUnitPufDetail(selectedUnitId);
      if (poses.length > 0) {
        setSlots(buildEmptySlots(poses));
        setActiveSlotIdx(0);
      }
    }
  }, [selectedUnitId, loadUnitPufDetail, poses, buildEmptySlots]);

  const verifyServerQuality = async (poseId: PufPoseId, imageDataUrl: string) => {
    const res = await apiRequest<{ quality: PufQualityCheckResult }>(
      '/api/company/puf/quality-check',
      {
        method: 'POST',
        body: JSON.stringify({ poseId, imageDataUrl }),
      }
    );
    return res.quality;
  };

  const completedCount = useMemo(() => slots.filter((s) => Boolean(s.dataUrl)).length, [slots]);
  const allPassed = useMemo(
    () => slots.length === 10 && slots.every((s) => s.dataUrl && s.quality?.passed),
    [slots]
  );

  const selectedUnit = units.find((u) => u.id === selectedUnitId);
  const activeSlot = slots[activeSlotIdx];
  const activePose = poses.find((p) => p.poseId === activeSlot?.poseId);

  const handleEnrollSubmit = async () => {
    if (!selectedUnitId || completedCount < 10) return;
    setEnrolling(true);
    try {
      const hasUpload = slots.some((s) => s.source === 'UPLOAD_FALLBACK');
      const hasCamera = slots.some((s) => s.source === 'LIVE_CAMERA');
      const enrollmentMode =
        hasUpload && hasCamera ? 'HYBRID' : hasUpload ? 'UPLOAD_FALLBACK' : 'LIVE_CAMERA';

      const res = await apiRequest<{ seal: PufSealSummary }>(
        `/api/company/puf/units/${selectedUnitId}/enroll`,
        {
          method: 'POST',
          body: JSON.stringify({
            sealDescription,
            enrollmentMode,
            captures: slots.map((s) => ({
              poseId: s.poseId,
              sampleIndex: s.sampleIndex,
              imageDataUrl: s.dataUrl!,
            })),
          }),
        }
      );

      setExistingSeal(res.seal);
      showToast(
        `Optical PUF seal ${res.seal.sealCode} enrolled with 10 reference images across 5 orientations.`,
        'success'
      );
      await loadInitial();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Optical PUF enrollment failed', 'error');
    } finally {
      setEnrolling(false);
    }
  };

  const handleRevokeSeal = async (sealId: string) => {
    try {
      const res = await apiRequest<{ seal: PufSealSummary }>(
        `/api/company/puf/seals/${sealId}/revoke`,
        { method: 'PATCH' }
      );
      setExistingSeal((prev) => (prev ? { ...prev, ...res.seal } : null));
      showToast('Optical PUF seal revoked.', 'info');
      await loadInitial();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to revoke seal', 'error');
    }
  };

  const handleSaveCalibration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!calibration) return;
    setSavingCalib(true);
    try {
      const res = await apiRequest<{ calibration: PufCalibrationSettingsDto }>(
        '/api/company/puf/calibration',
        {
          method: 'PATCH',
          body: JSON.stringify({
            calibrationName: calibration.calibrationName,
            weightGeometric: Number(calibration.weightGeometric),
            weightTexture: Number(calibration.weightTexture),
            weightStructural: Number(calibration.weightStructural),
            weightReflectance: Number(calibration.weightReflectance),
            passThreshold: Number(calibration.passThreshold),
            inconclusiveThreshold: Number(calibration.inconclusiveThreshold),
            minSharpnessScore: Number(calibration.minSharpnessScore),
            maxGlareRatio: Number(calibration.maxGlareRatio),
          }),
        }
      );
      setCalibration(res.calibration);
      showToast('Calibration thresholds updated.', 'success');
      setShowCalibration(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Calibration update failed', 'error');
    } finally {
      setSavingCalib(false);
    }
  };

  if (loading) {
    return <SkeletonBlock className="h-96" />;
  }

  if (units.length === 0) {
    return (
      <EmptyState
        icon={<Fingerprint className="w-6 h-6" />}
        title="No registered physical units yet"
        description="Register a product unit with a cryptographic QR identity first before enrolling its 10-image Optical PUF seal."
        action={
          <Link
            to="/company/register-unit"
            className="neu-btn-primary rounded-xl px-5 py-2.5 text-sm font-semibold"
          >
            Register Product Unit
          </Link>
        }
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl md:text-3xl font-bold text-[#1A202C]">
            Optical PUF Seal Enrollment
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Capture 10 reference images across 5 guided camera orientations (2 per pose) to bind a
            physical micro-texture signature to a cryptographic unit.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCalibration((v) => !v)}
          className="neu-btn rounded-xl px-3.5 py-2 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-2 cursor-pointer"
        >
          <SlidersHorizontal className="w-4 h-4 text-[#059669]" />
          <span>Calibration Settings</span>
        </button>
      </div>

      {/* Collapsible Calibration Panel */}
      {showCalibration && calibration && (
        <form onSubmit={handleSaveCalibration} className="neu-card rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-[#1A202C]">
              Server CV Calibration & Quality Thresholds
            </h2>
            <span className="text-[11px] font-mono-tabular text-slate-500">
              Weights must total 100%
            </span>
          </div>

          <div className="grid sm:grid-cols-4 gap-3 text-xs">
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Geometric (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={calibration.weightGeometric}
                onChange={(e) =>
                  setCalibration({ ...calibration, weightGeometric: Number(e.target.value) })
                }
                className="w-full neu-input rounded-xl px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">LBP Texture (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={calibration.weightTexture}
                onChange={(e) =>
                  setCalibration({ ...calibration, weightTexture: Number(e.target.value) })
                }
                className="w-full neu-input rounded-xl px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Structural HOG (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={calibration.weightStructural}
                onChange={(e) =>
                  setCalibration({ ...calibration, weightStructural: Number(e.target.value) })
                }
                className="w-full neu-input rounded-xl px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Reflectance (%)</label>
              <input
                type="number"
                min={0}
                max={100}
                value={calibration.weightReflectance}
                onChange={(e) =>
                  setCalibration({ ...calibration, weightReflectance: Number(e.target.value) })
                }
                className="w-full neu-input rounded-xl px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Pass Score (/1000)</label>
              <input
                type="number"
                min={300}
                max={980}
                value={calibration.passThreshold}
                onChange={(e) =>
                  setCalibration({ ...calibration, passThreshold: Number(e.target.value) })
                }
                className="w-full neu-input rounded-xl px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Inconclusive (/1000)
              </label>
              <input
                type="number"
                min={200}
                max={900}
                value={calibration.inconclusiveThreshold}
                onChange={(e) =>
                  setCalibration({
                    ...calibration,
                    inconclusiveThreshold: Number(e.target.value),
                  })
                }
                className="w-full neu-input rounded-xl px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Min Sharpness</label>
              <input
                type="number"
                min={20}
                max={95}
                value={calibration.minSharpnessScore}
                onChange={(e) =>
                  setCalibration({ ...calibration, minSharpnessScore: Number(e.target.value) })
                }
                className="w-full neu-input rounded-xl px-3 py-2"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Max Glare (%)</label>
              <input
                type="number"
                min={5}
                max={50}
                value={calibration.maxGlareRatio}
                onChange={(e) =>
                  setCalibration({ ...calibration, maxGlareRatio: Number(e.target.value) })
                }
                className="w-full neu-input rounded-xl px-3 py-2"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingCalib}
              className="neu-btn-primary rounded-xl px-4 py-2 text-xs font-semibold cursor-pointer disabled:opacity-60"
            >
              {savingCalib ? 'Saving...' : 'Save Calibration'}
            </button>
          </div>
        </form>
      )}

      {/* Target Unit Selection & Metadata */}
      <div className="neu-card rounded-2xl p-5 grid md:grid-cols-12 gap-4 items-end">
        <div className="md:col-span-6">
          <label
            htmlFor="puf-unit-select"
            className="block text-xs font-semibold text-slate-700 mb-1.5"
          >
            Select Registered Product Unit
          </label>
          <select
            id="puf-unit-select"
            value={selectedUnitId}
            onChange={(e) => setSelectedUnitId(e.target.value)}
            className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm"
          >
            {units.map((u) => (
              <option key={u.id} value={u.id}>
                {u.serialNumber} — {u.productName} [{u.status}]
                {u.hasPufSeal ? ` (PUF: ${u.pufSealCode || 'Enrolled'})` : ''}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-4">
          <label
            htmlFor="puf-seal-desc"
            className="block text-xs font-semibold text-slate-700 mb-1.5"
          >
            Seal / Material Note (Optional)
          </label>
          <input
            id="puf-seal-desc"
            type="text"
            value={sealDescription}
            onChange={(e) => setSealDescription(e.target.value)}
            placeholder="e.g. Holographic micro-fiber foil cap seal"
            className="w-full neu-input rounded-xl px-3.5 py-2.5 text-sm"
          />
        </div>

        <div className="md:col-span-2 flex items-center justify-end">
          {selectedUnit && <StatusLabel status={selectedUnit.status} />}
        </div>
      </div>

      {/* Existing Seal Banner if Already Enrolled */}
      {loadingUnitDetail ? (
        <SkeletonBlock className="h-40" />
      ) : (
        existingSeal && (
          <div className="neu-card rounded-2xl p-5 space-y-4 border border-emerald-200/70">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-[#059669]">
                  <ShieldCheck className="w-5 h-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-display font-bold text-base text-[#1A202C]">
                      Enrolled Seal {existingSeal.sealCode}
                    </h2>
                    <StatusLabel status={existingSeal.enrollmentStatus} />
                  </div>
                  <p className="font-mono-tabular text-[11px] text-slate-500 mt-0.5">
                    Commitment: {existingSeal.templateCommitment.slice(0, 24)}… ·{' '}
                    {existingSeal.templates?.length ?? existingSeal.referenceImageCount} Templates ·{' '}
                    {existingSeal.enrolledAt
                      ? formatDateTime(existingSeal.enrolledAt)
                      : 'Pending'}
                  </p>
                </div>
              </div>

              {existingSeal.enrollmentStatus === 'ENROLLED' && (
                <button
                  type="button"
                  onClick={() => void handleRevokeSeal(existingSeal.id)}
                  className="neu-btn rounded-xl px-3 py-2 text-xs font-semibold text-[#DC2626] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>Revoke Seal</span>
                </button>
              )}
            </div>

            {existingSeal.templates && existingSeal.templates.length > 0 && (
              <div className="grid grid-cols-5 sm:grid-cols-10 gap-2 pt-2">
                {existingSeal.templates.map((tpl) => (
                  <div
                    key={tpl.id}
                    className="neu-inset rounded-xl p-1.5 text-center space-y-1"
                  >
                    {tpl.cropPreviewDataUrl ? (
                      <img
                        src={tpl.cropPreviewDataUrl}
                        alt={`${tpl.poseId} #${tpl.sampleIndex}`}
                        className="w-full aspect-square rounded-lg object-cover bg-slate-900"
                      />
                    ) : (
                      <div className="w-full aspect-square rounded-lg bg-slate-200" />
                    )}
                    <p className="font-mono-tabular text-[9px] text-slate-600 truncate">
                      {tpl.poseId.replace('POSE_', '')} #{tpl.sampleIndex}
                    </p>
                    <p className="font-mono-tabular text-[9px] font-bold text-[#059669]">
                      Q:{tpl.qualityScore}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </div>
        )
      )}

      {/* Guided 10-Capture / 5-Orientation Enrollment Grid */}
      {selectedUnit && selectedUnit.status === 'AVAILABLE' ? (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          {/* Left: 10-Slot Progress Matrix */}
          <div className="lg:col-span-5 neu-card rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#1A202C]">
                10 Reference Captures (5 Angles × 2)
              </h2>
              <span className="font-mono-tabular text-xs font-bold text-[#059669]">
                {completedCount}/10 Ready
              </span>
            </div>

            <div className="space-y-2">
              {poses.map((pose) => {
                const slot1Idx = slots.findIndex(
                  (s) => s.poseId === pose.poseId && s.sampleIndex === 1
                );
                const slot2Idx = slots.findIndex(
                  (s) => s.poseId === pose.poseId && s.sampleIndex === 2
                );
                const s1 = slots[slot1Idx];
                const s2 = slots[slot2Idx];

                return (
                  <div key={pose.poseId} className="neu-inset rounded-xl p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[#1A202C]">{pose.label}</span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { slot: s1, idx: slot1Idx, label: 'Shot #1' },
                        { slot: s2, idx: slot2Idx, label: 'Shot #2' },
                      ].map(({ slot, idx, label }) => {
                        const isActive = idx === activeSlotIdx;
                        const captured = Boolean(slot?.dataUrl);
                        const passed = Boolean(slot?.quality?.passed);
                        return (
                          <button
                            key={label}
                            type="button"
                            onClick={() => setActiveSlotIdx(idx)}
                            className={`rounded-xl px-2.5 py-2 text-left text-xs transition-all cursor-pointer flex items-center justify-between ${
                              isActive
                                ? 'bg-[#059669] text-white shadow-xs'
                                : captured
                                  ? passed
                                    ? 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                                    : 'bg-amber-50 text-amber-900 border border-amber-200'
                                  : 'bg-white/60 text-slate-600'
                            }`}
                          >
                            <span className="font-semibold truncate">{label}</span>
                            {captured ? (
                              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <Camera className="w-3.5 h-3.5 shrink-0 opacity-70" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div className="pt-2 space-y-2">
              <button
                type="button"
                disabled={enrolling || completedCount < 10}
                onClick={() => void handleEnrollSubmit()}
                className="w-full neu-btn-primary rounded-xl py-3 px-4 text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {enrolling ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Extracting Features & Enrolling Seal...</span>
                  </>
                ) : (
                  <>
                    <Fingerprint className="w-4 h-4" />
                    <span>
                      {allPassed
                        ? 'Commit 10-Image Optical PUF Template'
                        : `Submit Enrollment (${completedCount}/10 Captured)`}
                    </span>
                  </>
                )}
              </button>

              {completedCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setSlots(buildEmptySlots(poses));
                    setActiveSlotIdx(0);
                  }}
                  className="w-full neu-btn rounded-xl py-2 text-xs font-semibold text-slate-600 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset All 10 Captures</span>
                </button>
              )}
            </div>
          </div>

          {/* Right: Active Guided Camera / Upload Capture */}
          <div className="lg:col-span-7">
            {activePose && activeSlot && (
              <PufCameraCapture
                key={`${activePose.poseId}-${activeSlot.sampleIndex}`}
                pose={activePose}
                sampleLabel={`Reference Shot #${activeSlot.sampleIndex} of 2 (${activeSlotIdx + 1}/10)`}
                capturedDataUrl={activeSlot.dataUrl}
                qualityResult={activeSlot.quality}
                verifyServerQuality={verifyServerQuality}
                disabled={enrolling}
                onCaptured={({ dataUrl, quality, source }) => {
                  setSlots((prev) =>
                    prev.map((s, idx) =>
                      idx === activeSlotIdx ? { ...s, dataUrl, quality, source } : s
                    )
                  );
                  // Auto-advance to next empty slot if quality passed
                  if (quality.passed) {
                    const nextEmpty = slots.findIndex(
                      (s, idx) => idx > activeSlotIdx && !s.dataUrl
                    );
                    if (nextEmpty >= 0) {
                      setActiveSlotIdx(nextEmpty);
                    }
                  }
                }}
                onRecapture={() => {
                  setSlots((prev) =>
                    prev.map((s, idx) =>
                      idx === activeSlotIdx ? { ...s, dataUrl: null, quality: null } : s
                    )
                  );
                }}
              />
            )}
          </div>
        </div>
      ) : (
        selectedUnit && (
          <div className="neu-card rounded-2xl p-5 text-sm text-slate-600">
            Unit <strong>{selectedUnit.serialNumber}</strong> has status{' '}
            <strong>{selectedUnit.status}</strong>. Optical PUF templates can only be enrolled or
            re-enrolled while the unit is <strong>AVAILABLE</strong> prior to order allocation.
          </div>
        )
      )}
    </div>
  );
};
