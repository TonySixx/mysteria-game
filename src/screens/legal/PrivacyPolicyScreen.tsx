import markdown from '../../../docs/legal/privacy-policy.md?raw';
import { LegalDocumentScreen } from './LegalDocumentScreen';

export default function PrivacyPolicyScreen() {
  return <LegalDocumentScreen document="privacy" markdown={markdown} />;
}
