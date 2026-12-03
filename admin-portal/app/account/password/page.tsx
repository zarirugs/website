import { headers } from "next/headers";
import { redirect } from "next/navigation";
import AuthFrame from "@/components/AuthFrame";
import PasswordForm from "@/components/PasswordForm";
import { authenticatedAdminContext } from "@/lib/server/guard";

export const metadata = { title: "Change password | ZARI Operations" };

export default async function ChangePasswordPage() {
  const context = await authenticatedAdminContext(new Request("https://admin.zarirugs.com", { headers: await headers() }));
  if (!context) redirect("/login?next=password");
  return (
    <AuthFrame title="Change your password" intro="Use at least 12 characters. You’ll sign in again after saving.">
      <PasswordForm mode="change" />
    </AuthFrame>
  );
}
