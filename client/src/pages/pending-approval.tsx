import { useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Clock, Shield, CheckCircle, Trash2, Loader2, Mail, RefreshCw } from "lucide-react";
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
    if (!schoolId || !/^\d{6}$/.test(deletionCode)) {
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
    <div className="min-h-screen bg-gradient-to-br from-blue-950 via-indigo-950 to-purple-950 dark:from-gray-950 dark:via-blue-950 dark:to-indigo-950 flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-6">
        {/* Logo */}
        <div className="flex justify-center mb-8">
          <img 
            src={logoImage} 
            alt="Yearbuk Logo" 
            className="h-20 w-auto"
          />
        </div>

        <Card className="border-white/10 bg-white/5 backdrop-blur-xl shadow-2xl">
          <CardHeader className="space-y-1 text-center">
            <div className="flex justify-center mb-4">
              <div className="rounded-full bg-amber-500/10 p-3">
                <Clock className="h-8 w-8 text-amber-400" />
              </div>
            </div>
            <CardTitle className="text-2xl font-bold text-white">
              Pending Approval
            </CardTitle>
            <CardDescription className="text-gray-300 text-base">
              Your school email has been verified. Your registration is now awaiting approval by the Yearbuk admin team.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-6">
            <div className="space-y-4">
              {/* Status Steps */}
              <div className="space-y-3">
                <div className="flex items-start gap-3">
                  <div className="mt-1">
                    <CheckCircle className="h-5 w-5 text-green-400" />
                  </div>
                  <div>
                    <h4 className="text-white font-medium">Email Verified</h4>
                    <p className="text-sm text-gray-400">Your email has been successfully verified.</p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="mt-1">
                    <Clock className="h-5 w-5 text-amber-400" />
                  </div>
                  <div>
                    <h4 className="text-white font-medium">Pending Review</h4>
                    <p className="text-sm text-gray-400">
                      Our team is currently reviewing your registration documents.
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="mt-1">
                    <Shield className="h-5 w-5 text-gray-500" />
                  </div>
                  <div>
                    <h4 className="text-gray-400 font-medium">Account Activation</h4>
                    <p className="text-sm text-gray-500">
                      You'll receive access once approved.
                    </p>
                  </div>
                </div>
              </div>

              {/* Information Box */}
              <div className="mt-6 p-4 bg-blue-500/5 rounded-lg border border-blue-500/20">
                <h4 className="text-white font-semibold mb-2 flex items-center gap-2">
                  <Clock className="h-4 w-4 text-blue-400" />
                  What happens next?
                </h4>
                <ul className="space-y-2 text-sm text-gray-300">
                  <li className="flex items-start gap-2">
                    <span className="text-blue-400 mt-1">•</span>
                    <span>Our moderation team will review your school registration within 3-5 business days.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-blue-400 mt-1">•</span>
                    <span>You'll receive an email notification once your account is approved or if we need additional information.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="text-blue-400 mt-1">•</span>
                    <span>Once approved, you can log in and start managing your school's yearbooks and memories.</span>
                  </li>
                </ul>
              </div>

              {/* Actions */}
              <div className="space-y-3 pt-4">
                <Button
                  onClick={() => setLocation("/login")}
                  className="w-full bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700 text-white"
                  data-testid="button-back-to-login"
                >
                  Back to Login
                </Button>

                <div className="text-center">
                  <p className="text-sm text-gray-400">
                    Need help?{" "}
                    <a 
                      href="mailto:support@yearbuk.com" 
                      className="text-blue-400 hover:text-blue-300 underline"
                      data-testid="link-contact-support"
                    >
                      Contact Support
                    </a>
                  </p>
                </div>

                {(
                  <div className="mt-6 border-t border-white/10 pt-5">
                    {!showDeleteForm ? (
                      <div className="text-center space-y-3">
                        <p className="text-sm text-gray-400">
                          Changed your mind? You can permanently withdraw this school registration.
                        </p>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => {
                            setShowDeleteForm(true);
                            if (!schoolId) setDeleteError("We couldn't identify this registration. Please reopen the school email verification link or contact support@yearbuk.com.");
                          }}
                          disabled={!schoolId}
                          className="w-full border-red-400/40 bg-red-500/5 text-red-300 hover:bg-red-500/15 hover:text-red-200 disabled:cursor-not-allowed disabled:opacity-60"
                          data-testid="button-delete-pending-registration"
                        >
                          <Trash2 className="mr-2 h-4 w-4" />
                          Delete Registration
                        </Button>
                        {!schoolId && (
                          <p className="text-xs text-amber-300/90">
                            Registration details could not be loaded. Reopen your school verification email link to enable deletion.
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3 rounded-lg border border-red-400/20 bg-red-500/5 p-4">
                        <div>
                          <h4 className="font-semibold text-white">Permanently delete registration?</h4>
                          <p className="mt-1 text-sm text-gray-300">
                            This removes your pending school registration and its uploaded verification document. This action cannot be undone.
                          </p>
                        </div>
                        <div className="space-y-2">
                          <p className="text-sm text-gray-300">For security, we'll send a 6-digit confirmation code to your registered school email address. The code expires after 5 minutes.</p>
                          {!codeSent ? (
                            <Button type="button" onClick={requestDeletionCode} disabled={isSendingCode} className="w-full bg-blue-600 text-white hover:bg-blue-700">
                              {isSendingCode ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Sending code...</> : <><Mail className="mr-2 h-4 w-4" />Send confirmation code</>}
                            </Button>
                          ) : (
                            <>
                              <Label htmlFor="delete-school-code" className="text-gray-200">Email verification code</Label>
                              <Input
                                id="delete-school-code"
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                maxLength={6}
                                value={deletionCode}
                                onChange={(event) => setDeletionCode(event.target.value.replace(/\D/g, "").slice(0, 6))}
                                placeholder="Enter 6-digit code"
                                className="border-white/20 bg-white/10 text-white placeholder:text-white/40"
                              />
                              <Button type="button" variant="outline" onClick={requestDeletionCode} disabled={isSendingCode} className="w-full border-white/20 bg-white/5 text-white hover:bg-white/10">
                                <RefreshCw className="mr-2 h-4 w-4" />Resend code
                              </Button>
                            </>
                          )}
                        </div>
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
                            className="flex-1 border-white/20 bg-white/5 text-white hover:bg-white/10"
                          >
                            Cancel
                          </Button>
                          <Button
                            type="button"
                            onClick={handleDeleteRegistration}
                            disabled={isDeleting || !codeSent || deletionCode.length !== 6}
                            className="flex-1 bg-red-600 text-white hover:bg-red-700"
                            data-testid="button-confirm-delete-registration"
                          >
                            {isDeleting ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Deleting...</> : "Confirm permanent deletion"}
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
