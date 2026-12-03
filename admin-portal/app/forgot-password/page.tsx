import AuthFrame from "@/components/AuthFrame";
import PasswordForm from "@/components/PasswordForm";

export const metadata = { title: "Forgot password | ZARI Operations" };

export default function ForgotPasswordPage() {
  return (
    <AuthFrame title="Forgot your password?" intro="Enter the email you use to sign in to ZARI Operations.">
      <PasswordForm mode="forgot" />
    </AuthFrame>
  );
}
