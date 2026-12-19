import type { Metadata } from "next";
import { ProfileRoute } from "@/components/profile/ProfilePage";

export const metadata: Metadata = { title: "Profile · Backlog" };

// Not wrapped in AuthGate: visitors open this signed out.
export default function ProfilePage() {
  return <ProfileRoute />;
}
