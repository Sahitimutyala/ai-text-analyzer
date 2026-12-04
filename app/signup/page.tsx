// The sign-up page ("/signup"). proxy.ts sends signed-in visitors on to "/".
import type { Metadata } from "next";
import AuthForm from "@/components/AuthForm";

export const metadata: Metadata = { title: "Create account · AI Text Analyzer" };

export default function SignUpPage() {
  return <AuthForm mode="signup" />;
}
