// The sign-in page ("/signin"). proxy.ts sends signed-in visitors on to "/".
import type { Metadata } from "next";
import AuthForm from "@/components/AuthForm";

export const metadata: Metadata = { title: "Sign in · AI Text Analyzer" };

export default function SignInPage() {
  return <AuthForm mode="signin" />;
}
