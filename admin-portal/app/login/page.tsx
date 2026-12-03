import LoginForm from "@/components/LoginForm";

export const metadata = { title: "Sign in | ZARI Operations" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  const destinations = { instagram: "/dashboard/instagram", password: "/account/password" };
  return <LoginForm destination={next === "instagram" || next === "password" ? destinations[next] : "/dashboard"} />;
}
