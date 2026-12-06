import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSession } from "@/platform/auth/session";
import { SignInForm } from "../auth-forms";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const { next } = await searchParams;
  if (await getSession()) redirect(next?.startsWith("/") ? next : "/");
  return <SignInForm next={next} />;
}
