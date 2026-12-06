import { isMailEnabled } from "@/platform/mail";
import { ForgotPasswordForm } from "../auth-forms";

export const dynamic = "force-dynamic";

export default function ForgotPasswordPage() {
  return <ForgotPasswordForm mailEnabled={isMailEnabled()} />;
}
