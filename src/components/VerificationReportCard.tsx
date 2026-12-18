import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  ShieldAlert,
  CheckCircle2,
  Download,
  Printer,
  RotateCcw,
  ArrowRight,
  Info,
  Fingerprint,
  AlertTriangle,
} from 'lucide-react';
import { ProductImage } from './NeumorphicUI';
import { formatDateTime } from '../services/api';
import {
  downloadDualLayerCertificate,
  downloadVerificationCertificate,
} from '../utils/fileDownload';
import { useToast } from '../contexts/ToastContext';
import type { PufVerificationReportDto, VerificationApiResponse } from '../types';

interface VerificationReportCardProps {
  report: VerificationApiResponse;
  pufReport?: PufVerificationReportDto | null;
  onRetryScan: () => void;
  onStartPufChallenge?: () => void;
}

export const VerificationReportCard: React.FC<VerificationReportCardProps> = ({
  report,
  pufReport,
  onRetryScan,
  onStartPufChallenge,
}) => {
  const { showToast } = useToast();
  const [downloading, setDownloading] = useState(false);

  const effectivePufReport = pufReport || report.pufReport || null;
  const isSuccess = report.result === 'SUCCESS';
  const isAlreadyVerified = report.result === 'ALREADY_VERIFIED';

  // If Dual-Layer Optical PUF finished, render dedicated Dual-Layer Verdict Card
  if (effectivePufReport) {
    const dualPassed = effectivePufReport.overallDualStatus === 'DUAL_LAYER_VERIFICATION_PASSED';
    const isInconclusive =
      effectivePufReport.overallDualStatus === 'CAPTURE_QUALITY_INSUFFICIENT' ||
      effectivePufReport.overallDualStatus === 'POSE_ALIGNMENT_FAILED' ||
      effectivePufReport.overallDualStatus === 'CHALLENGE_EXPIRED';

    const handleDownloadDual = async () => {
      setDownloading(true);
      try {
        await downloadDualLayerCertificate(
          effectivePufReport.id,
          effectivePufReport.verificationReference
        );
        showToast('Dual-layer authentication certificate downloaded.', 'success');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Download failed', 'error');
      } finally {
        setDownloading(false);
      }
    };

    return (
      <section
        aria-label="Dual-Layer Verification Report"
        className="neu-card rounded-3xl p-6 md:p-8 max-w-3xl mx-auto space-y-6"
      >
        <div className="flex flex-col items-center text-center">
          <div
            className={`w-16 h-16 rounded-2xl border flex items-center justify-center shadow-xs ${
              dualPassed
                ? 'bg-[#ECFDF5] border-emerald-200 text-[#059669]'
                : isInconclusive
                  ? 'bg-amber-50 border-amber-200 text-amber-600'
                  : 'bg-red-50 border-red-200 text-[#DC2626]'
            }`}
          >
            {dualPassed ? (
              <ShieldCheck className="w-9 h-9" />
            ) : isInconclusive ? (
              <AlertTriangle className="w-9 h-9" />
            ) : (
              <ShieldAlert className="w-9 h-9" />
            )}
          </div>

          <h2
            className={`font-display text-xl md:text-2xl font-extrabold mt-4 tracking-tight ${
              dualPassed
                ? 'text-[#047857]'
                : isInconclusive
                  ? 'text-amber-700'
                  : 'text-[#DC2626]'
            }`}
          >
            {effectivePufReport.overallDualStatus.replace(/_/g, ' ')}
          </h2>

          <p className="text-sm text-slate-700 mt-2 max-w-xl leading-relaxed">
            {effectivePufReport.decisionReason}
          </p>
        </div>

        {/* Summary Metrics */}
        <div className="grid sm:grid-cols-4 gap-3 text-xs">
          <div className="neu-inset rounded-xl p-3.5">
            <span className="text-slate-500 block">Layer 1 (Digital QR)</span>
            <span className="font-bold text-[#059669] mt-1 block">
              {effectivePufReport.digitalVerificationStatus}
            </span>
          </div>
          <div className="neu-inset rounded-xl p-3.5">
            <span className="text-slate-500 block">Layer 2 (Optical PUF)</span>
            <span
              className={`font-bold mt-1 block ${
                dualPassed ? 'text-[#059669]' : 'text-[#DC2626]'
              }`}
            >
              {effectivePufReport.physicalVerificationStatus}
            </span>
          </div>
          <div className="neu-inset rounded-xl p-3.5">
            <span className="text-slate-500 block">CV Similarity Score</span>
            <span className="font-mono-tabular font-bold text-[#1A202C] text-sm mt-1 block">
              {effectivePufReport.overallScore} / 1000
            </span>
          </div>
          <div className="neu-inset rounded-xl p-3.5">
            <span className="text-slate-500 block">Geometry / Quality</span>
            <span className="font-mono-tabular font-semibold text-[#1A202C] mt-1 block">
              {effectivePufReport.geometryStatus} · {effectivePufReport.imageQualityStatus}
            </span>
          </div>
        </div>

        {/* Per-Pose Optical CV Breakdown */}
        {effectivePufReport.perPoseScores.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="font-display text-sm font-bold text-[#1A202C]">
              Challenged Orientation Breakdown (3 Randomized Angles)
            </h3>
            <div className="grid sm:grid-cols-3 gap-3">
              {effectivePufReport.perPoseScores.map((pose) => (
                <div key={pose.poseId} className="neu-inset rounded-xl p-3 text-xs space-y-1.5">
                  <div className="flex items-center justify-between font-bold text-[#1A202C]">
                    <span className="truncate">{pose.poseId.replace('POSE_', '')}</span>
                    <span className="font-mono-tabular text-[#059669]">
                      {pose.overallPoseScore}/1000
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px] text-slate-600 font-mono-tabular">
                    <span>Geo: {pose.geometricScore}</span>
                    <span>Tex: {pose.textureScore}</span>
                    <span>Str: {pose.structuralScore}</span>
                    <span>Refl: {pose.reflectanceScore}</span>
                  </div>
                  <p className="text-[10px] text-slate-500">
                    Template #{pose.sampleIndexMatched} · Sharpness {pose.sharpnessScore} · Glare{' '}
                    {pose.glareRatio}%
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        <dl className="grid sm:grid-cols-2 gap-3 text-xs">
          <div className="neu-inset rounded-xl p-3.5">
            <dt className="text-slate-500">Dual-Layer Reference</dt>
            <dd className="font-mono-tabular font-bold text-[#1A202C] mt-1">
              {effectivePufReport.verificationReference}
            </dd>
          </div>
          <div className="neu-inset rounded-xl p-3.5">
            <dt className="text-slate-500">PUF Seal & Algorithm</dt>
            <dd className="font-mono-tabular font-semibold text-[#1A202C] mt-1">
              {effectivePufReport.sealCode || report.pufSealCode || 'PUF'} ·{' '}
              {effectivePufReport.algorithmVersion}
            </dd>
          </div>
          {effectivePufReport.templateCommitment && (
            <div className="neu-inset rounded-xl p-3.5 sm:col-span-2">
              <dt className="text-slate-500">Bound SHA-256 Template Commitment</dt>
              <dd className="font-mono-tabular font-semibold text-[#059669] mt-1 break-all">
                {effectivePufReport.templateCommitment}
              </dd>
            </div>
          )}
        </dl>

        <div className="flex flex-wrap gap-3 justify-center no-print">
          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownloadDual()}
            className="neu-btn-primary rounded-xl px-4 py-2.5 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
          >
            <Download className="w-4 h-4" />
            <span>{downloading ? 'Downloading...' : 'Download Dual-Layer Report'}</span>
          </button>

          {!dualPassed && onStartPufChallenge && (
            <button
              type="button"
              onClick={onStartPufChallenge}
              className="neu-btn rounded-xl px-4 py-2.5 text-xs font-semibold text-[#059669] inline-flex items-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Retry 3-Pose PUF Challenge</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="neu-btn rounded-xl px-4 py-2.5 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-2 cursor-pointer"
          >
            <Printer className="w-4 h-4 text-[#059669]" />
            <span>Print Report</span>
          </button>

          <Link
            to="/customer/orders"
            className="neu-btn rounded-xl px-4 py-2.5 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-2"
          >
            <span>My Orders</span>
          </Link>
        </div>

        <div className="pt-4 border-t border-slate-300/50 flex items-start gap-2 text-[11px] text-slate-500 leading-relaxed">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-slate-400" />
          <p>
            Prototype Optical PUF verification measures real pixel-level ORB-like keypoint
            geometry, spatial LBP texture, HOG structure, and directional reflectance correlation
            against the manufacturer&apos;s 10-image enrolled seal template under calibrated
            thresholds.
          </p>
        </div>
      </section>
    );
  }

  // Layer 1 Passed + PUF Challenge Required
  if (isSuccess && report.pufRequired) {
    return (
      <section
        aria-label="Layer 1 Verified - Optical PUF Required"
        className="neu-card rounded-3xl p-6 md:p-8 max-w-2xl mx-auto text-center space-y-5"
      >
        <div className="w-16 h-16 rounded-2xl bg-[#ECFDF5] border border-emerald-200 flex items-center justify-center text-[#059669] mx-auto">
          <Fingerprint className="w-9 h-9" />
        </div>
        <div>
          <span className="inline-block px-3 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-[11px] font-bold text-[#059669]">
            STEP 1 OF 2 COMPLETE — DIGITAL QR VERIFIED
          </span>
          <h2 className="font-display text-xl md:text-2xl font-extrabold text-[#1A202C] mt-3">
            Proceed to Physical Optical PUF Challenge
          </h2>
          <p className="text-sm text-slate-600 mt-2 max-w-lg mx-auto">{report.reason}</p>
        </div>

        <div className="neu-inset rounded-2xl p-4 text-xs text-left grid sm:grid-cols-2 gap-3">
          <div>
            <span className="text-slate-500 block">Product</span>
            <span className="font-bold text-[#1A202C]">{report.productName}</span>
          </div>
          <div>
            <span className="text-slate-500 block">Bound Optical Seal</span>
            <span className="font-mono-tabular font-bold text-[#059669]">
              {report.pufSealCode}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap gap-3 justify-center">
          {onStartPufChallenge && (
            <button
              type="button"
              onClick={onStartPufChallenge}
              className="neu-btn-primary rounded-xl px-5 py-3 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Fingerprint className="w-4 h-4" />
              <span>Start 3-Angle Optical PUF Challenge</span>
            </button>
          )}
          <button
            type="button"
            onClick={onRetryScan}
            className="neu-btn rounded-xl px-4 py-3 text-xs font-semibold text-slate-600 cursor-pointer"
          >
            Back to Scanner
          </button>
        </div>
      </section>
    );
  }

  const handleDownloadReport = async () => {
    if (!report.verificationId) return;
    setDownloading(true);
    try {
      await downloadVerificationCertificate(
        report.verificationId,
        report.verificationReference || 'CERTIFICATE'
      );
      showToast('Verification certificate downloaded.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Download failed', 'error');
    } finally {
      setDownloading(false);
    }
  };

  if (isSuccess || isAlreadyVerified) {
    return (
      <section
        aria-label="Verification Certificate"
        className="neu-card rounded-3xl p-6 md:p-8 max-w-2xl mx-auto"
      >
        <div className="flex flex-col items-center text-center">
          <div className="w-16 h-16 rounded-2xl bg-[#ECFDF5] border border-emerald-200 flex items-center justify-center text-[#059669] shadow-xs">
            <ShieldCheck className="w-9 h-9" />
          </div>

          <h2 className="font-display text-xl md:text-2xl font-extrabold text-[#047857] mt-4 tracking-tight">
            {isAlreadyVerified
              ? 'ALREADY VERIFIED'
              : 'AUTHENTIC PRODUCT — IDENTITY VERIFIED'}
          </h2>

          <p className="text-sm text-slate-600 mt-2 max-w-lg leading-relaxed">
            {isAlreadyVerified
              ? 'This product identity was already authenticated for your order. Displaying the original verification certificate without duplicating records.'
              : 'The scanned product identity matches the original company-registered identity assigned to your order.'}
          </p>
        </div>

        <div className="mt-6 pt-6 border-t border-slate-300/60 flex flex-col sm:flex-row gap-4 items-center">
          <div className="w-24 h-24 rounded-2xl overflow-hidden bg-[#E3E6EB] shrink-0">
            <ProductImage
              src={report.imageUrl}
              alt={report.productName || 'Verified Product'}
              className="w-full h-full object-cover"
            />
          </div>
          <div className="flex-1 text-center sm:text-left">
            <p className="text-xs text-slate-500">
              <span>{report.brand}</span>
              <span aria-hidden="true"> · </span>
              <span>{report.companyName}</span>
            </p>
            <h3 className="font-display text-lg font-bold text-[#1A202C] mt-0.5">
              {report.productName}
            </h3>
            <p className="font-mono-tabular text-xs text-slate-600 mt-1">
              Order {report.orderNumber} · Serial {report.serialNumber}
            </p>
          </div>
        </div>

        <dl className="mt-6 grid sm:grid-cols-2 gap-3 text-xs">
          <div className="neu-inset rounded-xl p-3.5">
            <dt className="text-slate-500">Verification Reference</dt>
            <dd className="font-mono-tabular font-bold text-[#1A202C] mt-1">
              {report.verificationReference}
            </dd>
          </div>
          <div className="neu-inset rounded-xl p-3.5">
            <dt className="text-slate-500">
              {isAlreadyVerified ? 'Original Verified Timestamp' : 'Verification Timestamp'}
            </dt>
            <dd className="font-medium text-[#1A202C] mt-1">
              {report.timestamp ? formatDateTime(report.timestamp) : 'Recorded'}
            </dd>
          </div>
          <div className="neu-inset rounded-xl p-3.5">
            <dt className="text-slate-500">Batch & Unit Code</dt>
            <dd className="font-mono-tabular font-semibold text-[#1A202C] mt-1">
              {report.batchNumber} · {report.unitCode}
            </dd>
          </div>
          <div className="neu-inset rounded-xl p-3.5">
            <dt className="text-slate-500">Manufacturing Date</dt>
            <dd className="font-mono-tabular font-semibold text-[#1A202C] mt-1">
              {report.manufacturingDate || 'Recorded'}
            </dd>
          </div>
          <div className="neu-inset rounded-xl p-3.5 sm:col-span-2">
            <dt className="text-slate-500">Masked SHA-256 Hash</dt>
            <dd className="font-mono-tabular font-semibold text-[#059669] mt-1">
              {report.maskedHash}
            </dd>
          </div>
        </dl>

        <div className="mt-5 grid sm:grid-cols-3 gap-2.5 text-xs font-medium text-[#1A202C]">
          <div className="neu-card-sm rounded-xl px-3 py-2.5 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" />
            <span>Manufacturer Record Matched</span>
          </div>
          <div className="neu-card-sm rounded-xl px-3 py-2.5 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" />
            <span>Customer Order Record Matched</span>
          </div>
          <div className="neu-card-sm rounded-xl px-3 py-2.5 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#059669] shrink-0" />
            <span>SHA-256 Verification Successful</span>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap gap-3 justify-center no-print">
          {report.verificationId && (
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownloadReport()}
              className="neu-btn-primary rounded-xl px-4 py-2.5 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <Download className="w-4 h-4" />
              <span>
                {downloading ? 'Downloading...' : 'Download Verification Report'}
              </span>
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="neu-btn rounded-xl px-4 py-2.5 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-2 cursor-pointer"
          >
            <Printer className="w-4 h-4 text-[#059669]" />
            <span>Print Certificate</span>
          </button>
          <Link
            to="/customer/orders"
            className="neu-btn rounded-xl px-4 py-2.5 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-2"
          >
            <span>View Order</span>
          </Link>
          <Link
            to="/customer"
            className="neu-btn rounded-xl px-4 py-2.5 text-xs font-semibold text-slate-600 inline-flex items-center gap-1.5"
          >
            <span>Back to Dashboard</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="mt-6 pt-4 border-t border-slate-300/50 flex items-start gap-2 text-[11px] text-slate-500 leading-relaxed">
          <Info className="w-4 h-4 shrink-0 mt-0.5 text-slate-400" />
          <p>
            TrustMart verifies the registered cryptographic product identity and its binding to your
            order. It does not independently verify physical material composition or package contents.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Verification Failed Warning"
      className="neu-card rounded-3xl p-6 md:p-8 max-w-xl mx-auto"
    >
      <div className="flex flex-col items-center text-center">
        <div className="w-16 h-16 rounded-2xl bg-red-50 border border-red-200 flex items-center justify-center text-[#DC2626]">
          <ShieldAlert className="w-9 h-9" />
        </div>

        <h2 className="font-display text-xl md:text-2xl font-extrabold text-[#DC2626] mt-4 tracking-tight">
          PRODUCT VERIFICATION FAILED
        </h2>

        <p className="text-sm font-medium text-[#1A202C] mt-2">{report.reason}</p>

        {report.verificationReference && (
          <p className="font-mono-tabular text-xs text-slate-500 mt-2">
            Attempt Reference: {report.verificationReference} · Order {report.orderNumber}
          </p>
        )}
      </div>

      <div className="mt-6 neu-inset rounded-2xl p-4 text-xs text-slate-600 leading-relaxed">
        A failed digital identity check indicates that the scanned QR does not match the registered
        identity assigned to this order. Do not conclude physical counterfeiting without contacting
        the seller or manufacturer, as labels or orders may have been mismatched during packing.
      </div>

      <div className="mt-6 flex flex-wrap gap-3 justify-center">
        <button
          type="button"
          onClick={onRetryScan}
          className="neu-btn-primary rounded-xl px-5 py-2.5 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
        >
          <RotateCcw className="w-4 h-4" />
          <span>Retry Scan</span>
        </button>
        <Link
          to="/customer/orders"
          className="neu-btn rounded-xl px-4 py-2.5 text-sm font-semibold text-[#1A202C]"
        >
          View My Orders
        </Link>
      </div>
    </section>
  );
};
