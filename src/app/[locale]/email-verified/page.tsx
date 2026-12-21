import type { Metadata } from "next";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ResendVerificationForm } from "@/features/auth/components/resend-verification-form";
import { LocaleLink } from "@/i18n/client";
import { getDictionary, resolvePageLocale } from "@/i18n/server";
import { buildLocaleAlternates } from "@/i18n/seo";

export async function generateMetadata({
  params,
}: PageProps<"/[locale]/email-verified">): Promise<Metadata> {
  const locale = resolvePageLocale((await params).locale);
  const { metadata } = await getDictionary(locale);
  return {
    title: metadata.emailVerified.title,
    description: metadata.emailVerified.description,
    alternates: buildLocaleAlternates("/email-verified", locale),
    robots: { index: false, follow: false },
  };
}

// Better Auth redirects here after the verification link is used; a failed
// attempt appends `?error=<CODE>`. Success is derived only from its absence —
// the page itself changes no state.
export default async function EmailVerifiedPage({
  params,
  searchParams,
}: PageProps<"/[locale]/email-verified">) {
  const locale = resolvePageLocale((await params).locale);
  const { auth, validation } = await getDictionary(locale);
  const query = await searchParams;
  const failed = Boolean(query.error);
  const t = auth.recovery.verified;

  return (
    <section className="mx-auto flex min-h-[calc(100vh-4rem)] max-w-xl items-center px-4 py-12 sm:px-6">
      <Card className="w-full shadow-xl shadow-black/5">
        <CardHeader>
          <Badge variant="secondary" className="w-fit">
            {t.badge}
          </Badge>
          <CardTitle className="mt-4 text-2xl">
            {failed ? t.failureTitle : t.successTitle}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <p role={failed ? "alert" : "status"}>
            {failed ? t.failureMessage : t.successMessage}
          </p>
          {failed && (
            <ResendVerificationForm
              t={t.resend}
              placeholder={auth.recovery.forgot.emailPlaceholder}
              validation={validation}
            />
          )}
          <LocaleLink
            href="/login"
            className="text-foreground rounded-sm font-semibold underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
          >
            {t.signIn}
          </LocaleLink>
        </CardContent>
      </Card>
    </section>
  );
}
