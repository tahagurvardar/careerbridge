"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { KeyRound, LoaderCircle } from "lucide-react";
import { useRouter } from "next/navigation";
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
  createResetPasswordSchema,
  type ResetPasswordValues,
} from "@/features/auth/schemas";
import { resetPasswordAction } from "@/features/auth/server/actions";
import type { AuthDictionary, ValidationDictionary } from "@/i18n/dictionary";

export function ResetPasswordForm({
  token,
  t,
  validation,
}: {
  token: string;
  t: AuthDictionary["recovery"]["reset"];
  validation: ValidationDictionary;
}) {
  const router = useRouter();
  const [serverMessage, setServerMessage] = useState<string | null>(null);
  const schema = useMemo(
    () => createResetPasswordSchema(validation),
    [validation],
  );
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordValues>({
    resolver: zodResolver(schema),
    defaultValues: { token, password: "", confirmPassword: "" },
  });

  const onSubmit = handleSubmit(async (values) => {
    setServerMessage(null);

    try {
      const result = await resetPasswordAction(values);

      if (!result.success) {
        setServerMessage(result.message);
        Object.entries(result.fieldErrors ?? {}).forEach(([field, message]) => {
          if (message && field in values && field !== "token") {
            setError(field as keyof ResetPasswordValues, { message });
          }
        });
        return;
      }

      router.replace(result.redirectTo);
    } catch {
      setServerMessage(t.fallbackError);
    }
  });

  return (
    <Card className="mx-auto w-full max-w-md shadow-xl shadow-black/5">
      <CardHeader>
        <span className="bg-primary text-primary-foreground mb-4 flex size-11 items-center justify-center rounded-xl">
          <KeyRound aria-hidden="true" className="size-5" />
        </span>
        <CardTitle className="text-2xl">{t.cardTitle}</CardTitle>
        <CardDescription>{t.cardDescription}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} noValidate className="space-y-5">
          <input type="hidden" {...register("token")} />

          {serverMessage && (
            <div
              role="alert"
              className="border-destructive/30 bg-destructive/5 rounded-lg border p-3 text-sm"
            >
              {serverMessage}
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="password">{t.passwordLabel}</Label>
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              aria-invalid={Boolean(errors.password)}
              aria-describedby={
                errors.password ? "reset-password-error" : undefined
              }
              disabled={isSubmitting}
              {...register("password")}
            />
            {errors.password?.message && (
              <p
                id="reset-password-error"
                role="alert"
                className="text-destructive text-sm"
              >
                {errors.password.message}
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="confirmPassword">{t.confirmPasswordLabel}</Label>
            <Input
              id="confirmPassword"
              type="password"
              autoComplete="new-password"
              aria-invalid={Boolean(errors.confirmPassword)}
              aria-describedby={
                errors.confirmPassword ? "reset-confirm-error" : undefined
              }
              disabled={isSubmitting}
              {...register("confirmPassword")}
            />
            {errors.confirmPassword?.message && (
              <p
                id="reset-confirm-error"
                role="alert"
                className="text-destructive text-sm"
              >
                {errors.confirmPassword.message}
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
        </form>
      </CardContent>
    </Card>
  );
}
