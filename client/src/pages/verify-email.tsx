import { useState, useEffect } from "react";
import { useLocation, useRoute } from "wouter";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { CheckCircle2, Info, Loader2 } from "lucide-react";
import logoImage from "@assets/logo_background_null.png";

export default function VerifyEmail() {
  const [location] = useLocation();
  const isSchoolVerification = location.startsWith("/verify-school-email");
  const [, params] = useRoute(isSchoolVerification ? "/verify-school-email/:token" : "/verify-email/:token");
  const [, setLocation] = useLocation();

  const [isVerifying, setIsVerifying] = useState(true);
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  useEffect(() => {
    const verifyEmail = async () => {
      if (!params?.token) {
        setError("Invalid verification link");
        setIsVerifying(false);
        return;
      }

      try {
        const apiEndpoint = isSchoolVerification
          ? `/api/verify-school-email/${params.token}`
          : `/api/verify-email/${params.token}`;

        const response = await fetch(apiEndpoint);
        const data = await response.json();

        if (data.success) {
          setSuccess(true);
          setMessage(data.message);

          if (isSchoolVerification && data.schoolId) {
            localStorage.setItem("pendingSchoolId", String(data.schoolId));
          }
          const destination = isSchoolVerification
            ? "/pending-approval" + (data.schoolId ? "?schoolId=" + encodeURIComponent(data.schoolId) : "")
            : "/login";
          setTimeout(() => {
            setLocation(destination);
          }, 3000);
        } else {
          setError(data.message || "Verification failed");
        }
      } catch (err) {
        setError("Something went wrong. Please try again.");
      } finally {
        setIsVerifying(false);
      }
    };

    verifyEmail();
  }, [params?.token, setLocation, isSchoolVerification]);

  return (
    <div className="min-h-screen bg-[#07152f] flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="flex justify-center">
          <img
            src={logoImage}
            alt="Yearbuk logo"
            className="h-16 w-auto object-contain"
          />
        </div>

        <div className="rounded-xl border border-white/15 bg-[#0b1d3a] text-white shadow-none">
          <div className="px-6 pt-7 text-center">
            <h1 className="text-2xl font-semibold text-white">Email Verification</h1>
          </div>

          <div className="space-y-5 px-6 pb-7 pt-6">
            {isVerifying ? (
              <div className="py-5 text-center">
                <div className="mb-5 flex justify-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/10 bg-white/[0.05]">
                    <Loader2 className="h-7 w-7 animate-spin text-blue-400" data-testid="icon-verifying" />
                  </div>
                </div>
                <p className="text-base font-medium text-white">Verifying your email</p>
                <p className="mt-1 text-sm text-white/60">Please wait while we confirm your email address.</p>
              </div>
            ) : success ? (
              <div className="py-4 text-center">
                <div className="mb-5 flex justify-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-full border border-blue-400/20 bg-blue-500/10">
                    <CheckCircle2 className="h-7 w-7 text-blue-400" data-testid="icon-success" />
                  </div>
                </div>
                <h2 className="text-lg font-semibold text-white">Email verified successfully</h2>
                <p className="mt-2 text-sm leading-6 text-white/70">{message}</p>
                <p className="mt-4 text-sm text-white/50">
                  {isSchoolVerification
                    ? "Taking you to your pending approval page..."
                    : "Redirecting you to the login page..."}
                </p>
              </div>
            ) : (
              <div className="py-4 text-center">
                <div className="mb-5 flex justify-center">
                  <div className="flex h-14 w-14 items-center justify-center rounded-full border border-red-400/20 bg-red-500/10">
                    <Info className="h-7 w-7 text-red-300" data-testid="icon-error" />
                  </div>
                </div>
                <h2 className="text-lg font-semibold text-white">Email verification failed</h2>
                <Alert className="mt-4 border-red-400/20 bg-red-500/10 text-white">
                  <AlertDescription className="text-center text-sm text-red-100">
                    {error}
                  </AlertDescription>
                </Alert>
                <Button
                  onClick={() => setLocation("/login")}
                  className="mt-5 w-full bg-[#2563eb] text-white hover:bg-[#3b82f6]"
                  data-testid="button-back-to-login"
                >
                  Go to Login
                </Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
