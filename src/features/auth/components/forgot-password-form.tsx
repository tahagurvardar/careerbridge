"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { LoaderCircle, MailQuestion } from "lucide-react";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";

import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createForgotPasswordSchema,
  type ForgotPasswordValues,
} from "@/features/auth/schemas";
import { requestPasswordResetAction } from "@/features/auth/server/actions";
import { LocaleLink } from "@/i18n/client";
import type { AuthDictionary, ValidationDictionary } from "@/i18n/dictionary";

export function ForgotPasswordForm({
  t,
  validation,
}: {
  t: AuthDictionary["recovery"]["forgot"];
  validation: ValidationDictionary;
}) {
  const [message, setMessage] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);
  const schema = useMemo(
    () => createForgotPasswordSchema(validation),
    [validation],
  );
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    setMessage(null);

    try {
      const result = await requestPasswordResetAction(values);

      if (!result.success) {
        setMessage({ kind: "error", text: result.message });
        return;
      }

      setMessage({ kind: "success", text: result.message });
      reset();
    } catch {
      setMessage({ kind: "error", text: t.fallbackError });
    }
  });

  return (
    <Card className="mx-auto w-full max-w-md shadow-xl shadow-black/5">
      <CardHeader>
        <span className="bg-primary text-primary-foreground mb-4 flex size-11 items-center justify-center rounded-xl">
          <MailQuestion aria-hidden="true" className="size-5" />
        </span>
        <CardTitle className="text-2xl">{t.cardTitle}</CardTitle>
        <CardDescription>{t.cardDescription}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="space-y-5">
          {message && (
            <div
              role={message.kind === "error" ? "alert" : "status"}
              className={
                message.kind === "error"
                  ? "border-destructive/30 bg-destructive/5 rounded-lg border p-3 text-sm"
                  : "border-primary/30 bg-primary/5 rounded-lg border p-3 text-sm"
              }
            >
              {message.text}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="email">{t.emailLabel}</Label>
            <Input
              id="email"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder={t.emailPlaceholder}
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? "forgot-email-error" : undefined}
              disabled={isSubmitting}
              {...register("email")}
            />
            {errors.email?.message && (
              <p
                id="forgot-email-error"
                role="alert"
                className="text-destructive text-sm"
              >
                {errors.email.message}
              </p>
            )}
          </div>

          <Button
            type="submit"
            size="lg"
            className="w-full"
            disabled={isSubmitting}
          >
            {isSubmitting && (
              <LoaderCircle
                aria-hidden="true"
                className="animate-spin"
                data-icon="inline-start"
              />
            )}
            {isSubmitting ? t.submitting : t.submit}
          </Button>

          <p className="text-muted-foreground text-center text-sm">
            <LocaleLink
              href="/login"
              className="text-foreground rounded-sm font-semibold underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
            >
              {t.backToSignIn}
            </LocaleLink>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
