import { redirect } from "next/navigation";

export const metadata = { title: "Saved pieces", robots: { index: false, follow: false } };

export default function WishlistPage() {
  redirect("/account#saved-pieces");
}
