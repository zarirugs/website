import AuthFrame from "@/components/AuthFrame";
import PasswordForm from "@/components/PasswordForm";

export const metadata = { title: "Reset password | ZARI Operations", referrer: "no-referrer" };

export default function ResetPasswordPage() {
  return (
    <AuthFrame title="Reset your password" intro="Choose a new password with at least 12 characters.">
      <PasswordForm mode="reset" />
    </AuthFrame>
  );
}
