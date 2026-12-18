import { useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { CheckCircle, Clock, Trash2, Loader2, Mail, RefreshCw } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { apiRequest } from "@/lib/queryClient";
import logoImage from "@assets/logo_background_null.png";

export default function PendingApprovalPage() {
  const [, setLocation] = useLocation();
  const params = new URLSearchParams(window.location.search);
  const schoolId = params.get("schoolId") || localStorage.getItem("pendingSchoolId") || "";
  const [showDeleteForm, setShowDeleteForm] = useState(false);
  const [deletionCode, setDeletionCode] = useState("");
  const [isSendingCode, setIsSendingCode] = useState(false);
  const [codeSent, setCodeSent] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);

  const requestDeletionCode = async () => {
    if (!schoolId) return;
    setIsSendingCode(true);
    setDeleteError("");
    try {
      await apiRequest("POST", "/api/auth/pending-school-registration/request-deletion-code", { schoolId });
      setCodeSent(true);
    } catch (error: any) {
      const responseText = await error.response?.text?.();
      let responseData: any = {};
      try { responseData = responseText ? JSON.parse(responseText) : {}; } catch {}
      setDeleteError(responseData.message || "We couldn't send the verification code. Please try again.");
    } finally {
      setIsSendingCode(false);
    }
  };

  const handleDeleteRegistration = async () => {
    if (!schoolId || !/^\\d{6}$/.test(deletionCode)) {
      setDeleteError("Enter the 6-digit verification code sent to your email.");
      return;
    }
    setIsDeleting(true);
    setDeleteError("");
    try {
      await apiRequest("DELETE", "/api/auth/pending-school-registration", { schoolId, code: deletionCode });
      localStorage.removeItem("user");
      localStorage.removeItem("superAdminToken");
      localStorage.removeItem("pendingSchoolId");
      window.dispatchEvent(new Event("userChanged"));
      setLocation("/login");
    } catch (error: any) {
      const responseText = await error.response?.text?.();
      let responseData: any = {};
      try { responseData = responseText ? JSON.parse(responseText) : {}; } catch {}
      setDeleteError(responseData.message || "We couldn't delete this registration. Please try again.");
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#07152f] flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        <div className="flex justify-center">
          <img src={logoImage} alt="Yearbuk" className="h-18 w-auto" />
        </div>

        <Card className="border-white/10 bg-slate-950/40 shadow-none">
          <CardHeader className="items-center space-y-4 px-6 pb-4 pt-8 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-amber-400/20 bg-amber-400/10">
              <Clock className="h-6 w-6 text-amber-300" />
            </div>
            <div className="space-y-2">
              <CardTitle className="text-2xl font-semibold text-white">Pending approval</CardTitle>
              <CardDescription className="text-sm leading-relaxed text-white/65">
                Your email is verified. Your school registration is awaiting review.
              </CardDescription>
            </div>
          </CardHeader>

          <CardContent className="space-y-6 px-6 pb-7">
            <div className="flex items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.04] px-4 py-3">
              <CheckCircle className="h-4 w-4 text-emerald-400" />
              <span className="text-sm text-white/80">Email verified</span>
              <span className="mx-1 text-white/25">·</span>
              <Clock className="h-4 w-4 text-amber-300" />
              <span className="text-sm text-white/80">Awaiting review</span>
            </div>

            <p className="text-center text-sm text-white/55">
              We’ll email you when there’s an update.
            </p>

            <div className="space-y-3">
              <Button
                onClick={() => setLocation("/login")}
                className="w-full bg-blue-600 text-white hover:bg-blue-500"
                data-testid="button-back-to-login"
              >
                Back to Login
              </Button>
              <p className="text-center text-sm text-white/50">
                Need help?{" "}
                <a href="mailto:support@yearbuk.com" className="text-blue-400 underline-offset-4 hover:text-blue-300 hover:underline" data-testid="link-contact-support">
                  Contact support
                </a>
              </p>
            </div>

            <div className="border-t border-white/10 pt-5">
              {!showDeleteForm ? (
                <div className="space-y-3 text-center">
                  <p className="text-xs text-white/45">No longer want to register this school?</p>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setShowDeleteForm(true);
                      if (!schoolId) setDeleteError("We couldn't identify this registration. Please reopen the school email verification link or contact support@yearbuk.com.");
                    }}
                    disabled={!schoolId}
                    className="w-full border-white/15 bg-white/[0.03] text-white/70 hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
                    data-testid="button-delete-pending-registration"
                  >
                    <Trash2 className="mr-2 h-4 w-4" />
                    Delete registration
                  </Button>
                  {!schoolId && <p className="text-xs text-amber-300/80">Reopen your verification email link to enable deletion.</p>}
                </div>
              ) : (
                <div className="space-y-4 rounded-lg border border-red-400/20 bg-red-500/[0.04] p-4">
                  <div>
                    <h4 className="font-medium text-white">Delete this registration?</h4>
                    <p className="mt-1 text-sm text-white/60">
                      This permanently removes the pending registration and its uploaded verification document.
                    </p>
                  </div>
                  {!codeSent ? (
                    <Button type="button" onClick={requestDeletionCode} disabled={isSendingCode} className="w-full bg-blue-600 text-white hover:bg-blue-500">
                      {isSendingCode ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Sending code…</> : <><Mail className="mr-2 h-4 w-4" />Email me a confirmation code</>}
                    </Button>
                  ) : (
                    <div className="space-y-2">
                      <Label htmlFor="delete-school-code" className="text-white/80">6-digit email code</Label>
                      <Input
                        id="delete-school-code"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        value={deletionCode}
                        onChange={(event) => setDeletionCode(event.target.value.replace(/\\D/g, "").slice(0, 6))}
                        placeholder="Enter code"
                        className="border-white/15 bg-white/[0.05] text-white placeholder:text-white/35"
                      />
                      <Button type="button" variant="outline" onClick={requestDeletionCode} disabled={isSendingCode} className="w-full border-white/15 bg-white/[0.03] text-white hover:bg-white/10">
                        <RefreshCw className="mr-2 h-4 w-4" />Resend code
                      </Button>
                    </div>
                  )}
                  {deleteError && <p className="text-sm text-red-300" role="alert">{deleteError}</p>}
                  <div className="flex gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setShowDeleteForm(false);
                        setDeletionCode("");
                        setCodeSent(false);
                        setDeleteError("");
                      }}
                      disabled={isDeleting}
                      className="flex-1 border-white/15 bg-white/[0.03] text-white hover:bg-white/10"
                    >
                      Cancel
                    </Button>
                    <Button
                      type="button"
                      onClick={handleDeleteRegistration}
                      disabled={isDeleting || !codeSent || deletionCode.length !== 6}
                      className="flex-1 bg-red-600 text-white hover:bg-red-500"
                      data-testid="button-confirm-delete-registration"
                    >
                      {isDeleting ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Deleting…</> : "Confirm delete"}
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}
