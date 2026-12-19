import markdown from '../../../docs/legal/terms-of-service.md?raw';
import { LegalDocumentScreen } from './LegalDocumentScreen';

export default function TermsOfServiceScreen() {
  return <LegalDocumentScreen document="terms" markdown={markdown} />;
}
