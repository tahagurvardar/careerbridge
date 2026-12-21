import type { Metadata } from "next";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ResetPasswordForm } from "@/features/auth/components/reset-password-form";
import { LocaleLink } from "@/i18n/client";
import { getDictionary, resolvePageLocale } from "@/i18n/server";
import { buildLocaleAlternates } from "@/i18n/seo";

// The reset token travels in the query string. Never send it onward in a
// Referer header, and keep the page out of search indexes.
export async function generateMetadata({
  params,
}: PageProps<"/[locale]/reset-password">): Promise<Metadata> {
  const locale = resolvePageLocale((await params).locale);
  const { metadata } = await getDictionary(locale);
  return {
    title: metadata.resetPassword.title,
    description: metadata.resetPassword.description,
    alternates: buildLocaleAlternates("/reset-password", locale),
    robots: { index: false, follow: false },
    referrer: "no-referrer",
  };
}

// Mirrors the server schema: tokens are short URL-safe ids.
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{16,128}$/;

export default async function ResetPasswordPage({
  params,
  searchParams,
}: PageProps<"/[locale]/reset-password">) {
  const locale = resolvePageLocale((await params).locale);
  const { auth, validation } = await getDictionary(locale);
  const query = await searchParams;
  const rawToken = Array.isArray(query.token) ? query.token[0] : query.token;
  const token = rawToken && TOKEN_PATTERN.test(rawToken) ? rawToken : null;
  const t = auth.recovery.reset;

  return (
    <section className="mx-auto grid min-h-[calc(100vh-4rem)] max-w-7xl items-center gap-12 px-4 py-12 sm:px-6 sm:py-16 lg:grid-cols-[1fr_0.82fr] lg:px-8">
      <div className="max-w-xl">
        <Badge variant="secondary">{t.badge}</Badge>
        <h1 className="mt-6 text-4xl font-semibold tracking-[-0.04em] text-balance sm:text-5xl">
          {t.title}
        </h1>
        <p className="text-muted-foreground mt-5 text-lg leading-8">
          {t.description}
        </p>
      </div>

      {token ? (
        <ResetPasswordForm token={token} t={t} validation={validation} />
      ) : (
        <Card className="mx-auto w-full max-w-md shadow-xl shadow-black/5">
          <CardHeader>
            <CardTitle className="text-2xl">{t.invalidTitle}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4 text-sm">
            <p>{t.invalidMessage}</p>
            <LocaleLink
              href="/forgot-password"
              className="text-foreground rounded-sm font-semibold underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
            >
              {t.requestNew}
            </LocaleLink>
          </CardContent>
        </Card>
      )}
    </section>
  );
}
