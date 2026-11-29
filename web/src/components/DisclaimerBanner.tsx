import { AlertTriangle } from 'lucide-react';
import { LEGAL_DISCLAIMER } from '../lib/prompts';

export function DisclaimerBanner() {
  return (
    <div className="disclaimer-banner no-print" role="note">
      <AlertTriangle size={18} style={{ flexShrink: 0, marginTop: 2 }} />
      <div>
        <strong>BC Court Evidence &amp; Legal Disclaimer:</strong> {LEGAL_DISCLAIMER}
      </div>
    </div>
  );
}
