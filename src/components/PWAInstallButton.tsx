import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        className="neu-btn rounded-xl px-3.5 py-2 text-xs font-semibold text-[#1A202C] inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-4 h-4 text-[#059669]" />
        <span>{compact ? 'Install' : 'Install App'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-title"
        >
          <div className="neu-card rounded-2xl max-w-md w-full p-6">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl neu-inset flex items-center justify-center text-[#059669]">
                  <Smartphone className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="pwa-install-title" className="font-display text-lg font-bold text-[#1A202C]">
                    Install TrustMart App
                  </h3>
                  <p className="text-xs text-slate-600">Standalone mobile experience</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close installation guide"
                className="neu-btn rounded-lg p-1.5 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="mt-4 space-y-2.5 text-sm text-slate-700 list-decimal list-inside">
                <li>Open TrustMart in Safari on your iPhone or iPad.</li>
                <li>Tap the <strong>Share</strong> icon in the Safari toolbar.</li>
                <li>Scroll down and select <strong>Add to Home Screen</strong>.</li>
              </ol>
            ) : (
              <ol className="mt-4 space-y-2.5 text-sm text-slate-700 list-decimal list-inside">
                <li>Open TrustMart over HTTPS in Google Chrome on Android.</li>
                <li>Tap the browser menu (three vertical dots) in the top right.</li>
                <li>Select <strong>Install app</strong> or <strong>Add to Home screen</strong>.</li>
              </ol>
            )}

            <p className="mt-4 text-xs text-slate-500 leading-relaxed">
              Camera scanning requires an HTTPS origin (or localhost) so Android Chrome can grant rear-camera access.
            </p>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full neu-btn-primary rounded-xl py-2.5 text-sm font-semibold cursor-pointer"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
};
