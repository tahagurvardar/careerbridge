"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { LoaderCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { useForm } from "react-hook-form";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  createForgotPasswordSchema,
  type ForgotPasswordValues,
} from "@/features/auth/schemas";
import { resendVerificationEmailAction } from "@/features/auth/server/actions";
import type { AuthDictionary, ValidationDictionary } from "@/i18n/dictionary";

export function ResendVerificationForm({
  t,
  placeholder,
  validation,
}: {
  t: AuthDictionary["recovery"]["verified"]["resend"];
  placeholder: string;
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
      const result = await resendVerificationEmailAction(values);
      setMessage({
        kind: result.success ? "success" : "error",
        text: result.message,
      });
      if (result.success) reset();
    } catch {
      setMessage({ kind: "error", text: t.fallbackError });
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-4">
      {message && (
        <div
          role={message.kind === "error" ? "alert" : "status"}
          className="rounded-lg border p-3 text-sm"
        >
          {message.text}
        </div>
      )}
      <div className="space-y-2">
        <Label htmlFor="resend-email">{t.emailLabel}</Label>
        <Input
          id="resend-email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder={placeholder}
          aria-invalid={Boolean(errors.email)}
          disabled={isSubmitting}
          {...register("email")}
        />
        {errors.email?.message && (
          <p role="alert" className="text-destructive text-sm">
            {errors.email.message}
          </p>
        )}
      </div>
      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting && (
          <LoaderCircle
            aria-hidden="true"
            className="animate-spin"
            data-icon="inline-start"
          />
        )}
        {isSubmitting ? t.submitting : t.submit}
      </Button>
    </form>
  );
}
