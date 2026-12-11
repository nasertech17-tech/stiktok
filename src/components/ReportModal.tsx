import React, { useState } from 'react';
import { Flag, X } from 'lucide-react';
import { LIMITS, type AppLanguage, type ReportRecord } from '../types/stiktok';
import { getT } from '../i18n/translations';

interface ReportModalProps {
  lang: AppLanguage;
  targetType: ReportRecord['targetType'];
  targetId: string;
  onSubmit: (reason: ReportRecord['reason'], details: string) => Promise<void>;
  onClose: () => void;
}

export const ReportModal: React.FC<ReportModalProps> = ({
  lang,
  onSubmit,
  onClose,
}) => {
  const t = getT(lang);
  const [reason, setReason] = useState<ReportRecord['reason']>('spam');
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await onSubmit(reason, details);
      onClose();
    } finally {
      setBusy(false);
    }
  };

  const reasons: ReportRecord['reason'][] = ['spam', 'harassment', 'copyright', 'misleading', 'safety'];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-md rounded-2xl border border-zinc-800 bg-[#0e0e13] p-6 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Flag className="w-4 h-4 text-[#FF2A7A]" />
            <h3 className="text-base font-semibold text-white">{t.reportModal.title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-2">
          <span className="text-xs font-medium text-zinc-400">{t.reportModal.reasonLabel}</span>
          <div className="space-y-1.5">
            {reasons.map((r) => (
              <label
                key={r}
                className={`flex items-center gap-3 rounded-xl border px-3.5 py-2.5 text-sm cursor-pointer transition-colors ${
                  reason === r
                    ? 'border-[#FF2A7A] bg-[#FF2A7A]/10 text-white'
                    : 'border-zinc-800 bg-[#16161d] text-zinc-300'
                }`}
              >
                <input
                  type="radio"
                  name="reportReason"
                  value={r}
                  checked={reason === r}
                  onChange={() => setReason(r)}
                  className="accent-[#FF2A7A]"
                />
                <span>{t.reportModal.reasons[r]}</span>
              </label>
            ))}
          </div>
        </div>

        <label className="block space-y-1">
          <span className="text-xs font-medium text-zinc-400">{t.reportModal.detailsLabel}</span>
          <textarea
            rows={3}
            maxLength={LIMITS.REPORT_DETAILS_MAX}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            className="w-full rounded-xl border border-zinc-800 bg-[#16161d] px-3.5 py-2 text-sm text-white focus:border-[#00E5FF] focus:outline-none"
          />
        </label>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] rounded-xl border border-zinc-700 px-4 text-sm font-medium text-zinc-300 hover:text-white cursor-pointer"
          >
            {t.reportModal.cancel}
          </button>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[42px] rounded-xl bg-[#FF2A7A] px-5 text-sm font-semibold text-white hover:bg-[#ff4289] disabled:opacity-60 cursor-pointer"
          >
            {busy ? '...' : t.reportModal.submit}
          </button>
        </div>
      </form>
    </div>
  );
};
