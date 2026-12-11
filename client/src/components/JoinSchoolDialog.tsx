import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { Loader2 } from "lucide-react";

type JoinSchoolDialogProps = {
  open: boolean;
  onClose: () => void;
  school: { id: string; organizationId?: string | null; name: string };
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
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl !bg-slate-950/90 backdrop-blur-2xl border border-white/20 text-white shadow-2xl">
        <DialogHeader>
          <DialogTitle className="text-white">Join {school.name}</DialogTitle>
          <DialogDescription className="text-white/70">Tell the school about your time there. The school will review and approve or reject your application.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-lg border border-white/20 bg-white/5 p-3">
            <Checkbox className="border-white/40 data-[state=checked]:bg-blue-600 data-[state=checked]:text-white" id="join-current-student" checked={isCurrentStudent} onCheckedChange={(checked) => setIsCurrentStudent(checked === true)} />
            <Label htmlFor="join-current-student" className="leading-5 text-white">Are you currently a student of {school.name}?</Label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="join-admission-year" className="text-white">Year of admission</Label>
              <Input id="join-admission-year" type="number" min="1900" max="2200" value={admissionYear} onChange={(event) => setAdmissionYear(event.target.value)} placeholder="e.g. 2018" className="bg-white/10 border-white/20 text-white placeholder:text-white/50" />
            </div>
            <div className="space-y-1">
              <Label htmlFor="join-graduation-year" className="text-white">{isCurrentStudent ? "Expected year of graduation" : "Year of graduation"}</Label>
              <Input id="join-graduation-year" type="number" min={admissionYear || "1900"} max="2200" value={graduationYear} onChange={(event) => setGraduationYear(event.target.value)} disabled={!isCurrentStudent && didNotGraduate} placeholder={isCurrentStudent ? "e.g. 2027" : "e.g. 2024"} className="bg-white/10 border-white/20 text-white placeholder:text-white/50 disabled:bg-white/5 disabled:text-white/40" />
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
                  <Input value={registeredName || ""} readOnly placeholder="Your registered account name" className="bg-white/10 border-white/20 text-white placeholder:text-white/50" />
                ) : (
                  <Input id="join-alumni-name" value={alumniName} onChange={(event) => setAlumniName(event.target.value)} placeholder="Name used while attending this school" className="bg-white/10 border-white/20 text-white placeholder:text-white/50" />
                )}
              </div>
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="join-student-number" className="text-white">Student Registration / Matriculation Number</Label>
            <Input id="join-student-number" value={studentNumber} onChange={(event) => setStudentNumber(event.target.value)} placeholder="Enter your student number (if applicable)" className="bg-white/10 border-white/20 text-white placeholder:text-white/50" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="join-additional-information" className="text-white">Additional information</Label>
            <Textarea id="join-additional-information" value={additionalInformation} onChange={(event) => setAdditionalInformation(event.target.value)} placeholder="Anything else that may help the school verify your record." rows={3} className="bg-white/10 border-white/20 text-white placeholder:text-white/50" />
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
