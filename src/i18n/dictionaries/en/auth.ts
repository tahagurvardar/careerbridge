export const auth = {
  login: {
    badge: "Secure account access",
    title: "Welcome back to your career workspace.",
    description:
      "Sign in with your email and password. CareerBridge will take you to the dashboard assigned to your verified platform role.",
    point1: "Database-backed sessions",
    point2: "Server-verified roles",
    point3: "Secure sign-out",
    cardTitle: "Sign in",
    cardDescription: "Continue to the workspace assigned to your account.",
    emailLabel: "Email address",
    emailPlaceholder: "you@example.com",
    passwordLabel: "Password",
    showPassword: "Show password",
    hidePassword: "Hide password",
    submit: "Sign in",
    submitting: "Signing in…",
    newTo: "New to CareerBridge?",
    createAccount: "Create an account",
    fallbackError: "Email or password is incorrect.",
  },
  register: {
    introEyebrow: "Choose your path",
    introTitle: "Create the workspace that fits your goals.",
    introDescription:
      "Choose a Candidate or Recruiter account, then create your secure CareerBridge sign-in.",
    stepAccountType: "1. Choose account type",
    stepAccountTypeDescription:
      "You can register publicly as a Candidate or Recruiter.",
    candidateTitle: "Candidate",
    candidateDescription:
      "Discover opportunities and build your career workspace.",
    candidatePoint1: "Professional profile",
    candidatePoint2: "Applications",
    candidatePoint3: "Saved opportunities",
    recruiterTitle: "Recruiter",
    recruiterDescription:
      "Prepare a workspace for your future hiring activity.",
    recruiterPoint1: "Company workspace",
    recruiterPoint2: "Job publishing",
    recruiterPoint3: "Applicant review",
    stepCreate: "2. Create your account",
    stepCreateDescription:
      "Use an email you can access. We will send a verification link to confirm it.",
    reviewTitle: "Please review your registration",
    openingDashboard: "Opening your dashboard…",
    fullNameLabel: "Full name",
    fullNamePlaceholder: "Alex Morgan",
    emailLabel: "Email address",
    emailPlaceholder: "you@example.com",
    passwordLabel: "Password",
    passwordGuidance:
      "Use 12–128 characters. A long, unique passphrase works well.",
    confirmPasswordLabel: "Confirm password",
    termsLabel: "I accept the Terms of Service and Privacy Policy.",
    submit: "Create account",
    submitting: "Creating account…",
    alreadyHaveAccount: "Already have an account?",
    signIn: "Sign in",
    fallbackError:
      "We could not create your account. Please try again shortly.",
  },
  serverMessages: {
    checkFields: "Check the highlighted fields and try again.",
    accountReady: "Your CareerBridge account is ready.",
    signedIn: "Signed in successfully.",
    invalidCredentials: "Email or password is incorrect.",
    tooManyAttempts: "Too many attempts. Please wait a minute and try again.",
    emailUnavailable:
      "We could not create an account with that email. Try signing in or use another email.",
    emailUnavailableField: "This email cannot be used for a new account.",
    registrationFailed: "We could not create your account. Please try again.",
    registrationFailedRetry:
      "We could not create your account. Please try again shortly.",
    signInFailed: "We could not sign you in. Please try again shortly.",
  },
  recovery: {
    forgotLink: "Forgot your password?",
    resetDoneNotice:
      "Your password was changed. Sign in with the new password.",
    forgot: {
      badge: "Account recovery",
      title: "Reset your password.",
      description:
        "Enter your account email. If an account exists, we will email a single-use link that expires shortly.",
      cardTitle: "Forgot password",
      cardDescription:
        "We will email reset instructions if the account exists.",
      emailLabel: "Email address",
      emailPlaceholder: "you@example.com",
      submit: "Send reset link",
      submitting: "Sending…",
      backToSignIn: "Back to sign in",
      sentMessage:
        "If an account exists for that email, a reset link has been sent. The link expires in 30 minutes and works once.",
      fallbackError:
        "We could not process the request. Please try again shortly.",
    },
    reset: {
      badge: "Account recovery",
      title: "Choose a new password.",
      description:
        "Use a long, unique password. Resetting signs you out of every device.",
      cardTitle: "New password",
      cardDescription: "Enter and confirm your new password.",
      passwordLabel: "New password",
      confirmPasswordLabel: "Confirm new password",
      submit: "Change password",
      submitting: "Changing…",
      invalidTitle: "This reset link is not valid.",
      invalidMessage:
        "The link is invalid, expired, or already used. Request a new one.",
      requestNew: "Request a new link",
      fallbackError:
        "We could not change the password. The link may have expired.",
    },
    verified: {
      resend: {
        emailLabel: "Email address",
        submit: "Send a new link",
        submitting: "Sending…",
        sent: "If the address belongs to an unverified account, a new verification link has been sent.",
        fallbackError: "We could not send the link. Please try again shortly.",
      },
      badge: "Email verification",
      successTitle: "Email verified.",
      successMessage: "Thank you. Your email address is now verified.",
      failureTitle: "Verification link not valid.",
      failureMessage:
        "The verification link is invalid or expired. Sign in to request a new one.",
      signIn: "Go to sign in",
    },
    serverMessages: {
      checkInbox: "Check your email to verify your address, then sign in.",
      verificationRequired:
        "Verify your email first. If the link is missing, we have sent a new one.",
      tooManyAttempts: "Too many attempts. Please wait and try again.",
    },
  },
};
