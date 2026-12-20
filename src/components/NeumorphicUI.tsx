import React, { useState } from 'react';
import {
  ShieldCheck,
  Package,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Truck,
  XCircle,
} from 'lucide-react';

export const TrustMartLogo: React.FC<{ compact?: boolean }> = ({ compact = false }) => (
  <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
    <span className="w-8 h-8 rounded-xl neu-card-sm flex items-center justify-center text-[#059669]">
      <ShieldCheck className="w-5 h-5" />
    </span>
    {!compact && (
      <span className="font-display font-bold text-lg tracking-tight text-[#1A202C]">
        TrustMart
      </span>
    )}
  </span>
);

export const StatusLabel: React.FC<{ status: string }> = ({ status }) => {
  const normalized = status.toUpperCase();
  if (
    normalized === 'VERIFIED' ||
    normalized === 'SUCCESS' ||
    normalized === 'ENROLLED' ||
    normalized === 'DUAL_LAYER_VERIFICATION_PASSED'
  ) {
    const label =
      normalized === 'ENROLLED'
        ? 'Enrolled'
        : normalized === 'DUAL_LAYER_VERIFICATION_PASSED'
          ? 'Dual-Layer Verified'
          : 'Verified';
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#059669] whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }
  if (normalized === 'DIGITAL_ONLY_VERIFIED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>QR Verified · PUF Pending</span>
      </span>
    );
  }
  if (normalized === 'ALREADY_VERIFIED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#047857] whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Already Verified</span>
      </span>
    );
  }
  if (normalized === 'PARTIALLY_VERIFIED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>Partially Verified</span>
      </span>
    );
  }
  if (
    normalized === 'FAILED' ||
    normalized === 'REVOKED' ||
    normalized === 'PHYSICAL_SEAL_MISMATCH' ||
    normalized === 'REPLAY_SUSPECTED'
  ) {
    const label =
      normalized === 'REVOKED'
        ? 'Revoked'
        : normalized === 'PHYSICAL_SEAL_MISMATCH'
          ? 'Seal Mismatch'
          : normalized === 'REPLAY_SUSPECTED'
            ? 'Replay Suspected'
            : 'Failed';
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#DC2626] whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        <span>{label}</span>
      </span>
    );
  }
  if (normalized === 'SHIPPED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 whitespace-nowrap">
        <Truck className="w-3.5 h-3.5 shrink-0 text-[#059669]" />
        <span>Shipped</span>
      </span>
    );
  }
  if (normalized === 'DELIVERED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#059669] whitespace-nowrap">
        <Package className="w-3.5 h-3.5 shrink-0" />
        <span>Delivered</span>
      </span>
    );
  }
  if (normalized === 'AVAILABLE') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#059669] whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Available</span>
      </span>
    );
  }
  if (normalized === 'ASSIGNED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>Assigned</span>
      </span>
    );
  }
  if (normalized === 'PROCESSING' || normalized === 'PLACED' || normalized === 'PENDING') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>{normalized.charAt(0) + normalized.slice(1).toLowerCase()}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 whitespace-nowrap">
      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
      <span>{status}</span>
    </span>
  );
};

export const ProductImage: React.FC<{
  src?: string;
  alt: string;
  className?: string;
}> = ({ src, alt, className = 'w-full h-48 object-cover' }) => {
  const [errored, setErrored] = useState(false);

  if (!src || errored) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#E3E6EB] text-slate-500 ${className}`}
        role="img"
        aria-label={alt}
      >
        <Package className="w-8 h-8 mb-1.5 text-slate-400" />
        <span className="text-xs font-medium px-3 text-center line-clamp-1">{alt}</span>
      </div>
    );
  }

  const isSvg = src.toLowerCase().endsWith('.svg');
  const resolvedClassName = isSvg
    ? `${className.replace('object-cover', 'object-contain')} bg-[#EEF1F5]`
    : className;

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setErrored(true)}
      className={resolvedClassName}
    />
  );
};

export const SkeletonBlock: React.FC<{ className?: string }> = ({ className = 'h-24' }) => (
  <div className={`animate-pulse rounded-2xl bg-[#DFE3E8] ${className}`} aria-hidden="true" />
);

export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="neu-card rounded-2xl p-8 md:p-12 text-center flex flex-col items-center max-w-lg mx-auto">
    <div className="w-12 h-12 rounded-2xl neu-inset flex items-center justify-center text-slate-500 mb-4">
      {icon}
    </div>
    <h3 className="font-display text-lg font-semibold text-[#1A202C]">{title}</h3>
    <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">{description}</p>
    {action && <div className="mt-5">{action}</div>}
  </div>
);

export const NeuCard: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className = '',
  children,
  ...props
}) => (
  <div className={`neu-card rounded-2xl ${className}`} {...props}>
    {children}
  </div>
);

export interface NeuButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'primary';
}

export const NeuButton: React.FC<NeuButtonProps> = ({
  variant = 'default',
  className = '',
  children,
  ...props
}) => (
  <button
    className={`rounded-xl px-4 py-2.5 text-sm font-semibold transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${
      variant === 'primary'
        ? 'bg-[#059669] text-white shadow-sm hover:bg-[#047857]'
        : 'neu-btn text-[#1A202C]'
    } ${className}`}
    {...props}
  >
    {children}
  </button>
);

export const NeuInput: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({
  className = '',
  ...props
}) => (
  <input
    className={`w-full neu-input rounded-xl px-3.5 py-2.5 text-sm text-[#1A202C] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#059669]/40 ${className}`}
    {...props}
  />
);

export const NeuTextarea: React.FC<React.TextareaHTMLAttributes<HTMLTextAreaElement>> = ({
  className = '',
  ...props
}) => (
  <textarea
    className={`w-full neu-input rounded-xl px-3.5 py-2.5 text-sm text-[#1A202C] placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#059669]/40 ${className}`}
    {...props}
  />
);

