import type { Metadata } from "next";

import { Badge } from "@/components/ui/badge";
import { ForgotPasswordForm } from "@/features/auth/components/forgot-password-form";
import { requireGuest } from "@/features/auth/server/session";
import { getDictionary, resolvePageLocale } from "@/i18n/server";
import { buildLocaleAlternates } from "@/i18n/seo";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/forgot-password">): Promise<Metadata> {
  const locale = resolvePageLocale((await params).locale);
  const { metadata } = await getDictionary(locale);
  return {
    title: metadata.forgotPassword.title,
    description: metadata.forgotPassword.description,
    alternates: buildLocaleAlternates("/forgot-password", locale),
    robots: { index: false, follow: false },
  };
}

export default async function ForgotPasswordPage({
  params,
}: PageProps<"/[locale]/forgot-password">) {
  await requireGuest();

  const locale = resolvePageLocale((await params).locale);
  const { auth, validation } = await getDictionary(locale);

  return (
    <section className="mx-auto grid min-h-[calc(100vh-4rem)] max-w-7xl items-center gap-12 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-[1fr_0.82fr] lg:px-8">
      <div className="max-w-xl">
        <Badge variant="secondary">{auth.recovery.forgot.badge}</Badge>
        <h1 className="mt-6 text-4xl font-semibold tracking-[-0.04em] text-balance sm:text-5xl">
          {auth.recovery.forgot.title}
        </h1>
        <p className="text-muted-foreground mt-5 text-lg leading-8">
          {auth.recovery.forgot.description}
        </p>
      </div>

      <ForgotPasswordForm t={auth.recovery.forgot} validation={validation} />
    </section>
  );
}
