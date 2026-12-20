import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { Loader2 } from "lucide-react";
import { CURRENT_YEAR } from "@shared/constants";

type JoinSchoolDialogProps = {
  open: boolean;
  onClose: () => void;
  school: { id: string; organizationId?: string | null; name: string; yearFounded?: number | string | null };
  registeredName?: string | null;
};

export default function JoinSchoolDialog({ open, onClose, school, registeredName }: JoinSchoolDialogProps) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [isCurrentStudent, setIsCurrentStudent] = useState(false);
  const [admissionYear, setAdmissionYear] = useState("");
  const [graduationYear, setGraduationYear] = useState("");
  const [didNotGraduate, setDidNotGraduate] = useState(false);
  const [nameUnchanged, setNameUnchanged] = useState(true);
  const [alumniName, setAlumniName] = useState("");
  const [studentNumber, setStudentNumber] = useState("");
  const [additionalInformation, setAdditionalInformation] = useState("");

  const currentYear = CURRENT_YEAR;
  const foundingYear = Number(school.yearFounded);
  const firstAdmissionYear = Number.isFinite(foundingYear) && foundingYear >= 1900 && foundingYear <= currentYear ? foundingYear : currentYear;
  const admissionYears = Array.from({ length: currentYear - firstAdmissionYear + 1 }, (_, index) => firstAdmissionYear + index);
  const graduationYears = isCurrentStudent
    ? Array.from({ length: 41 }, (_, index) => currentYear + index)
    : admissionYear
      ? Array.from({ length: Math.max(0, currentYear - Number(admissionYear) + 1) }, (_, index) => Number(admissionYear) + index)
      : [];

  const submit = useMutation({
    mutationFn: async () => {
      if (!school.organizationId) throw new Error("This school is not yet available for affiliation requests.");
      const relationshipType = isCurrentStudent ? "student" : "alumni";
      const payload: Record<string, unknown> = {
        schoolId: school.id,
        relationshipType,
        admissionYear: Number(admissionYear),
        customDetails: {
          studentRegistrationNumber: studentNumber.trim() || null,
          alumniName: relationshipType === "alumni" ? (nameUnchanged ? registeredName || "" : alumniName.trim()) : null,
          alumniNameUnchanged: relationshipType === "alumni" ? nameUnchanged : null,
          additionalInformation: additionalInformation.trim() || null,
        },
      };
      if (isCurrentStudent) payload.expectedGraduationYear = Number(graduationYear);
      else {
        payload.didNotGraduate = didNotGraduate;
        if (!didNotGraduate) payload.graduationYear = Number(graduationYear);
      }
      return apiRequest("POST", `/api/organizations/${school.organizationId}/affiliation-requests`, payload);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/me/affiliation-requests"] });
      queryClient.invalidateQueries({ queryKey: ["/api/me/affiliations"] });
      toast({ title: "Join School request submitted", description: "The school will review your application." });
      onClose();
    },
    onError: (error: Error) => toast({ title: "Could not submit request", description: error.message, variant: "destructive" }),
  });

  const validYear = (value: string) => /^\d{4}$/.test(value) && Number(value) >= 1900 && Number(value) <= 2200;
  const graduationValid = isCurrentStudent
    ? validYear(graduationYear) && Number(graduationYear) >= Number(admissionYear)
    : didNotGraduate || (validYear(graduationYear) && Number(graduationYear) >= Number(admissionYear));
  const alumniNameValid = isCurrentStudent || (nameUnchanged ? !!registeredName?.trim() : !!alumniName.trim());

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="!w-[calc(100vw-1rem)] !max-w-xl max-h-[calc(100dvh-1rem)] overflow-y-auto overscroll-contain p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:!w-[calc(100vw-2rem)] sm:max-h-[90vh] sm:p-6 !bg-slate-950/95 backdrop-blur-2xl border border-white/20 text-white shadow-2xl">
        <DialogHeader>
          <DialogTitle className="text-white">Join {school.name}</DialogTitle>
          <DialogDescription className="text-white/70">Tell the school about your time there. The school will review and approve or reject your application.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-lg border border-white/20 bg-white/5 p-3">
            <Checkbox className="border-white/40 data-[state=checked]:bg-blue-600 data-[state=checked]:text-white" id="join-current-student" checked={isCurrentStudent} onCheckedChange={(checked) => setIsCurrentStudent(checked === true)} />
            <Label htmlFor="join-current-student" className="leading-5 text-white">Are you currently a student of {school.name}?</Label>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-2">
            <div className="space-y-1">
              <Label htmlFor="join-admission-year" className="text-xs font-medium text-white/80">Admission year <span className="text-red-400">*</span></Label>
              <select
                id="join-admission-year"
                value={admissionYear}
                onChange={(event) => {
                  const value = event.target.value;
                  setAdmissionYear(value);
                  if (graduationYear && Number(graduationYear) < Number(value)) setGraduationYear("");
                }}
                className="h-10 w-full appearance-auto rounded-md border border-white/15 bg-[#0b1d3a] px-3 text-base text-white shadow-none focus:outline-none focus:ring-2 focus:ring-blue-400 sm:h-9 sm:text-sm"
              >
                <option value="" disabled>Select admission year</option>
                {admissionYears.map((year) => <option key={year} value={year} className="bg-white text-slate-950">{year}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="join-graduation-year" className="text-xs font-medium text-white/80">{isCurrentStudent ? "Expected graduation year" : "Graduation year"} <span className="text-red-400">*</span></Label>
              <select
                id="join-graduation-year"
                value={graduationYear}
                onChange={(event) => setGraduationYear(event.target.value)}
                disabled={!admissionYear || (!isCurrentStudent && didNotGraduate)}
                className="h-10 w-full appearance-auto rounded-md border border-white/15 bg-[#0b1d3a] px-3 text-base text-white shadow-none focus:outline-none focus:ring-2 focus:ring-blue-400 disabled:cursor-not-allowed disabled:opacity-50 sm:h-9 sm:text-sm"
              >
                <option value="" disabled>
                  {!admissionYear ? "Select admission year first" : didNotGraduate && !isCurrentStudent ? "Graduation year not applicable" : "Select graduation year"}
                </option>
                {graduationYears.map((year) => <option key={year} value={year} className="bg-white text-slate-950">{year}</option>)}
              </select>
              {!isCurrentStudent && (
                <div className="mt-2 flex items-center gap-2">
                  <Checkbox className="border-white/40 data-[state=checked]:bg-blue-600 data-[state=checked]:text-white" id="join-did-not-graduate" checked={didNotGraduate} onCheckedChange={(checked) => setDidNotGraduate(checked === true)} />
                  <Label htmlFor="join-did-not-graduate" className="text-white">I did not graduate from {school.name}</Label>
                </div>
              )}
            </div>
          </div>
          {!isCurrentStudent && (
            <div className="space-y-3 rounded-lg border border-white/20 bg-white/5 p-3">
              <div className="space-y-2">
                <Label htmlFor="join-alumni-name" className="text-white">Name</Label>
                <div className="flex items-center gap-2">
                  <Checkbox className="border-white/40 data-[state=checked]:bg-blue-600 data-[state=checked]:text-white" id="join-name-unchanged" checked={nameUnchanged} onCheckedChange={(checked) => setNameUnchanged(checked === true)} />
                  <Label htmlFor="join-name-unchanged" className="text-sm font-normal text-white">I have not changed my name since graduation.</Label>
                </div>
                {nameUnchanged ? (
                  <Input value={registeredName || ""} readOnly className="bg-white/10 border-white/20 text-white placeholder:text-white/50" />
                ) : (
                  <Input id="join-alumni-name" value={alumniName} onChange={(event) => setAlumniName(event.target.value)} className="bg-white/10 border-white/20 text-white placeholder:text-white/50" />
                )}
              </div>
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="join-student-number" className="text-white">Student Registration / Matriculation Number</Label>
            <Input id="join-student-number" value={studentNumber} onChange={(event) => setStudentNumber(event.target.value)} className="bg-white/10 border-white/20 text-white placeholder:text-white/50" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="join-additional-information" className="text-white">Additional information</Label>
            <Textarea id="join-additional-information" value={additionalInformation} onChange={(event) => setAdditionalInformation(event.target.value)} rows={3} className="bg-white/10 border-white/20 text-white placeholder:text-white/50" />
          </div>
          <Button className="w-full" onClick={() => submit.mutate()} disabled={submit.isPending || !validYear(admissionYear) || !graduationValid || !alumniNameValid || !school.organizationId}>
            {submit.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Submit Request
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
